/**
 * 队列的**结构性操作**（入队 / 插队 / 删除）—— 纯函数，不碰 audio、不碰 store、不读设置。
 *
 * ★ 为什么值得单独一个模块：`queue` / `order` / `cursor` 是三个互相约束的量 ——
 *   `queue` 是歌的数组，`order` 是**它的下标排列**（随机播放时与队列顺序不同），
 *   `cursor` 是 `order` 里的位置。动其中一个就必须同时维护另外两个，否则「下一首」会走到
 *   别的歌上、或者指到一个不存在的下标。这类账目曾经散在 player-core 的各处就地算，
 *   随机模式下才暴露（非随机时 order 恒等，写错了也看不出来），所以集中到这里，并且可以单测。
 *
 * ★ 不放 `shared/`：主进程用不到它（那是渲染层的播放状态），见 play-order.ts 的同一条说明。
 */

import { insertIntoOrderAfter } from './play-order'

/** 队列的三件套（与 player-core 的 store 字段同名同义） */
export interface QueueShape<T> {
  queue: T[]
  /** 播放顺序：queue 下标的排列 */
  order: number[]
  /** order 内的游标；-1 表示还没起播 */
  cursor: number
}

/** 删除的结果：除了新的三件套，还要告诉调用方「被删的那一批里有没有正在放的那一首」 */
export interface RemovalResult<T> extends QueueShape<T> {
  removedCurrent: boolean
}

/**
 * 追加到队尾（「加入播放队列」）。
 *
 * ★ 队列本来是空的、游标还停在 -1 时，把游标摆到第一首：否则「加入队列」之后点播放键
 *   毫无反应（`toggle` 在 `cursor < 0` 时直接返回），用户得先按一次「下一首」。
 *   注意这里**不自动播放** —— 入队就是入队。
 */
export function appendToQueue<T>(state: QueueShape<T>, songs: readonly T[]): QueueShape<T> {
  if (songs.length === 0) return state
  const base = state.queue.length
  return {
    queue: [...state.queue, ...songs],
    order: [...state.order, ...songs.map((_, i) => base + i)],
    cursor: state.cursor < 0 ? 0 : state.cursor
  }
}

/**
 * 插到**当前曲之后**（「下一首播放」）。
 *
 * ★ 插队点按当前曲的**队列下标**算（`order[cursor] + 1`），不是 `cursor + 1`：随机模式下
 *   两者是两个不同的排列，拿 cursor 当队列下标会把新歌塞进别的歌中间。
 * ★ order 的重建交给 play-order 的 `insertIntoOrderAfter`（新下标 + 旧下标整体后移）。
 * ★ 还没起播（cursor 越界）时退化成追加 —— 没有「当前曲」就没有「之后」。
 */
export function insertNextToQueue<T>(state: QueueShape<T>, songs: readonly T[]): QueueShape<T> {
  if (songs.length === 0) return state
  const { queue, order, cursor } = state
  if (cursor < 0 || cursor >= order.length) return appendToQueue(state, songs)

  const insertAt = order[cursor] + 1
  const nextQueue = [...queue]
  nextQueue.splice(insertAt, 0, ...songs)
  return {
    queue: nextQueue,
    order: insertIntoOrderAfter(order, cursor, insertAt, songs.length),
    cursor
  }
}

/**
 * 从队列里删掉指定下标（队列下标，不是 order 里的位置）。
 *
 * 删掉**正在放的那一首**时，游标原地停在「接替它的那一首」上：order 里它后面的成员会
 * 整体前移一格，于是同一个 `cursor` 自然指向原来的下一首（在队尾时钳到最后一格）。
 * 调用方据此决定要不要接着放（见 player-core 的 removeFromQueue）——这里只算状态。
 *
 * ★ 这一条曾经写成「游标置 -1」：留着的声音还在放，界面却已经没有当前曲了。
 */
export function removeQueueIndexes<T>(
  state: QueueShape<T>,
  indexes: readonly number[]
): RemovalResult<T> {
  const drop = new Set(indexes)
  const { queue, order, cursor } = state
  if (drop.size === 0) return { queue, order, cursor, removedCurrent: false }

  const currentIndex = cursor >= 0 && cursor < order.length ? order[cursor] : -1
  const remap = new Map<number, number>()
  let write = 0
  for (let i = 0; i < queue.length; i += 1) {
    if (!drop.has(i)) {
      remap.set(i, write)
      write += 1
    }
  }

  const nextQueue = queue.filter((_, i) => !drop.has(i))
  const nextOrder = order.filter((i) => !drop.has(i)).map((i) => remap.get(i) ?? 0)
  const removedCurrent = currentIndex >= 0 && drop.has(currentIndex)

  let nextCursor: number
  if (nextOrder.length === 0) {
    nextCursor = -1
  } else if (removedCurrent) {
    nextCursor = Math.min(cursor, nextOrder.length - 1)
  } else if (currentIndex >= 0 && remap.has(currentIndex)) {
    const at = nextOrder.indexOf(remap.get(currentIndex) as number)
    nextCursor = at >= 0 ? at : Math.min(cursor, nextOrder.length - 1)
  } else {
    // 游标本来就无效（没起播）：删歌不会让它变出意义来，只做钳位
    nextCursor = cursor < 0 ? -1 : Math.min(cursor, nextOrder.length - 1)
  }

  return { queue: nextQueue, order: nextOrder, cursor: nextCursor, removedCurrent }
}
