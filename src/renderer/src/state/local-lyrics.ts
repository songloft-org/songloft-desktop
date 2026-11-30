/**
 * 本地文件歌词的中转站。
 *
 * ★ 为什么单独一个模块：写的人在 useLocalFiles（收件箱拿到元数据），读的人在 player-core
 *   （加载歌词），而 useLocalFiles 已经依赖 usePlayer —— 让 player-core 反过来 import 它会成环。
 *   这里只存「本地歌词文本」，按 Song.id 索引，不持久化、不参与队列。
 */

const lyrics = new Map<number, string>()

export function setLocalLyric(songId: number, text: string | null | undefined): void {
  if (text?.trim()) lyrics.set(songId, text)
}

export function getLocalLyric(songId: number): string | null {
  return lyrics.get(songId) ?? null
}
