import type { LoadAll } from './infinite'

/**
 * 「播放全部」的收场分类：complete = 整份筛选都在队列里；empty = 一首都没起播；
 * incomplete = 续拉反复失败，队列可能不完整；cancelled = 列表身份已变（刷新 / 换筛选 / 卸载），
 * 新的一代接管，旧队列不该再被当成完整与否来提示。
 */
export type PlayAllResult = 'complete' | 'empty' | 'incomplete' | 'cancelled'

export type PlayAllOptions<T extends { id: number }> = {
  /** 起播时已在手的歌（可以是空：首屏还没回来时由续拉的第一页起播） */
  initial: T[]
  loadAll: LoadAll<T>
  /** 只调用一次：以第一批歌建立播放队列 */
  play: (songs: T[]) => void
  /** 起播之后逐页追加到队尾 */
  append: (songs: T[]) => void
  /** 总尝试次数（默认 2，与旧口径一致） */
  retries?: number
  retryDelayMs?: number
  sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 先起播、再后台补齐队列的纯编排：不依赖 React / 播放器实例，便于单测。
 *
 * ★ 起播只等已在手的那批歌，不等整份列表；首屏为空时则以续拉回来的第一页起播。
 * ★ 续拉每页按 id 去重后才追加；零新增由 loadAll 判为 failed，这里只负责有限重试与分类。
 * ★ cancelled 不重试：列表已经被换掉，再拉只会把新一代的歌接进旧队列。
 */
export async function playAllSongs<T extends { id: number }>({
  initial,
  loadAll,
  play,
  append,
  retries = 2,
  retryDelayMs = 400,
  sleep = defaultSleep
}: PlayAllOptions<T>): Promise<PlayAllResult> {
  const known = new Set<number>(initial.map((song) => song.id))
  let started = false
  const start = (songs: T[]) => {
    if (started || songs.length === 0) return
    started = true
    play(songs)
  }
  start(initial)

  for (let attempt = 0; attempt < retries; attempt += 1) {
    const result = await loadAll((added) => {
      const fresh = added.filter((song) => !known.has(song.id))
      if (fresh.length === 0) return
      for (const song of fresh) known.add(song.id)
      if (!started) start(fresh)
      else append(fresh)
    })
    if (result === 'complete') return started ? 'complete' : 'empty'
    if (result === 'cancelled') return 'cancelled'
    if (attempt + 1 < retries) await sleep(retryDelayMs)
  }
  return 'incomplete'
}
