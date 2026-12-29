import type { PlayMode } from '@shared/types'

import { mapLimit } from './concurrency'
import { identityOrder } from '@/state/play-order'

/** 当前曲前后各取多少首，保证恢复后“下一首/上一首”立即可用 */
export const QUEUE_RESTORE_NEIGHBORS = 6
/** 没有有效当前曲时，首批恢复原队列开头多少首 */
export const QUEUE_RESTORE_HEAD_LIMIT = 16
/** 剩余歌曲每批合并多少首（请求并发由调用方的 mapLimit 控制） */
export const QUEUE_RESTORE_MERGE_BATCH = 24

/**
 * 首批要取的**原始队列下标**：优先当前曲附近；没有当前曲时取队首。
 * 返回升序，便于直接按原顺序摆队列。
 */
export function initialRestoreIndices(
  total: number,
  currentIndex: number,
  neighbors = QUEUE_RESTORE_NEIGHBORS
): number[] {
  if (total <= 0) return []
  if (currentIndex >= 0 && currentIndex < total) {
    const from = Math.max(0, currentIndex - neighbors)
    const to = Math.min(total - 1, currentIndex + neighbors)
    return [
      currentIndex,
      ...Array.from({ length: to - from + 1 }, (_, i) => from + i).filter(
        (at) => at !== currentIndex
      )
    ]
  }
  return Array.from({ length: Math.min(total, QUEUE_RESTORE_HEAD_LIMIT) }, (_, i) => i)
}

/** 还没取的原始下标，保持原队列顺序 */
export function remainingRestoreIndices(total: number, done: ReadonlySet<number>): number[] {
  const out: number[] = []
  for (let i = 0; i < total; i += 1) if (!done.has(i)) out.push(i)
  return out
}

export interface RestoredQueueState<T> {
  queue: T[]
  order: number[]
  cursor: number
  /** queue 中每一项对应的**原始 lastQueue 下标**；重复 ID 也能正确重映射 */
  positions: number[]
}

/**
 * 把已取到的歌曲按原始下标合并进恢复队列。
 *
 * 循环/单曲：order 必须始终是 identity，否则在队列头部补入歌曲后“下一首”会跳序。
 * 随机：保留旧 order 的随机序列，只把新下标追加到末尾；正在播放的那一首通过原始下标
 * 重新定位，合并本身不碰音频、游标对应的 order 位置或歌词。
 */
export function mergeRestoredQueue<T>(
  state: RestoredQueueState<T>,
  fetched: ReadonlyMap<number, T>,
  mode: PlayMode
): RestoredQueueState<T> {
  const byPosition = new Map<number, T>()
  state.positions.forEach((at, index) => {
    const song = state.queue[index]
    if (song) byPosition.set(at, song)
  })
  for (const [at, song] of fetched) byPosition.set(at, song)
  if (byPosition.size === state.positions.length && fetched.size === 0) return state

  const entries = [...byPosition.entries()].sort((a, b) => a[0] - b[0])
  const positions = entries.map(([at]) => at)
  const queue = entries.map(([, song]) => song)
  const positionToNext = new Map<number, number>()
  positions.forEach((at, index) => positionToNext.set(at, index))

  let order: number[]
  let cursor = state.cursor
  if (mode === 'random') {
    const mapped = state.order.flatMap((oldIndex) => {
      const at = state.positions[oldIndex]
      const next = at == null ? undefined : positionToNext.get(at)
      return next == null ? [] : [next]
    })
    const present = new Set(mapped)
    for (let index = 0; index < queue.length; index += 1) {
      if (!present.has(index)) mapped.push(index)
    }
    order = mapped
    if (cursor >= 0) {
      const oldIndex = state.order[cursor]
      const at = state.positions[oldIndex]
      const next = at == null ? undefined : positionToNext.get(at)
      cursor = next == null ? -1 : order.indexOf(next)
    }
  } else {
    order = identityOrder(queue.length)
    if (cursor >= 0) {
      const oldIndex = state.order[cursor]
      const at = state.positions[oldIndex]
      const next = at == null ? undefined : positionToNext.get(at)
      cursor = next == null ? -1 : next
    }
  }

  return { queue, order, cursor, positions }
}

/** 在线队列恢复的请求并发上限；明显低于首页/曲库同时发出的请求量 */
export const QUEUE_RESTORE_CONCURRENCY = 4

export interface RestoreQueueRequestsOptions<T> {
  wanted: readonly number[]
  currentIndex: number
  fetchSong: (id: number) => Promise<T | null>
  /**
   * 按 ID **批量**取歌的通道（后端 v2.13.16 起 `POST /songs/batch`）。给了就优先走它：
   * 一批 indices 合成一次请求，而不是每首一个。缺失的 ID（已删除）不在返回的 Map 里，
   * 与 `fetchSong` 返回 null 同义。
   */
  fetchSongs?: (ids: number[]) => Promise<Map<number, T>>
  /** 每一批结果可合并时返回 false（用户已换掉/清空队列），并停止后续请求 */
  isActive: () => boolean
  onBatch: (fetched: ReadonlyMap<number, T>) => void
}

/**
 * 当前曲优先的分批恢复。每批最多 4 个请求，失败按缺失处理；批次之间检查 active，
 * 一旦用户开始另一轮播放或修改队列，就不再继续请求或合并。
 */
export async function restoreQueueRequests<T>(
  options: RestoreQueueRequestsOptions<T>
): Promise<void> {
  const { wanted, currentIndex, fetchSong, isActive, onBatch } = options
  const fetchSongs = options.fetchSongs
  const total = wanted.length
  if (total === 0) return
  const initial = initialRestoreIndices(total, currentIndex)
  const done = new Set<number>()
  /*
   * 批量通道失败一次就不再试：`/songs/batch` 是 v2.13.16 才有的，老服务端每批都会 404，
   * 不记住的话每一批都白挨一次失败再退回逐首。瞬时网络错误也走同一条路 —— 逐首取
   * 本来就是完整的兜底，损失只是一次多余的请求。
   */
  let batchUsable = fetchSongs != null

  const run = async (indices: number[]): Promise<void> => {
    if (indices.length === 0 || !isActive()) return
    if (batchUsable && fetchSongs) {
      const found = await fetchSongs(indices.map((at) => wanted[at])).catch(() => null)
      if (!isActive()) return
      if (found) {
        const fetched = new Map<number, T>()
        indices.forEach((at) => {
          done.add(at)
          const song = found.get(wanted[at])
          if (song) fetched.set(at, song)
        })
        onBatch(fetched)
        return
      }
      // 整批失败（接口不存在 / 网络错误）：这一批退回逐首，之后不再试批量
      batchUsable = false
    }
    const songs = await mapLimit(indices, QUEUE_RESTORE_CONCURRENCY, async (at) => {
      const song = await fetchSong(wanted[at]).catch(() => null)
      return [at, song] as const
    })
    if (!isActive()) return
    const fetched = new Map<number, T>()
    for (const [at, song] of songs) {
      done.add(at)
      if (song) fetched.set(at, song)
    }
    onBatch(fetched)
  }

  await run(initial)
  const rest = remainingRestoreIndices(total, done)
  for (let from = 0; from < rest.length; from += QUEUE_RESTORE_MERGE_BATCH) {
    if (!isActive()) return
    await run(rest.slice(from, from + QUEUE_RESTORE_MERGE_BATCH))
  }
}
