/**
 * 首页各数据带的**取数口径**。
 *
 * ★ 为什么把条数单独拎出来：首页以前「收藏取 500 首只展示 10 首、最近加入取 50 首只展示
 *   6 张专辑卡」，请求体里绝大多数歌曲既不上屏也不进队列，纯属拖慢首屏。条数写死在各
 *   处时，改展示数量与改请求数量是两件互不相干的事，迟早漂开；这里让两者共用一个常量。
 * ★ 最近加入是**按专辑去重**后取卡的：候选是歌（一首歌一行），同一张专辑会连续出现多首，
 *   所以候选数必须大于展示数，但不能像 50 首那样无谓放大。30 首在常见专辑（5–10 首）
 *   下足以凑满 6 张卡；重复专辑极多时宁可少一张卡，也不再追加请求（保持原有语义）。
 */

import type { Song, SongQuery } from '@shared/types'

/** 收藏行展示条数 = 请求条数（一屏横带） */
export const HOME_FAVORITE_LIMIT = 10
/** 「最近加入」候选歌曲数（按专辑去重前的上限） */
export const HOME_RECENT_ADDED_CANDIDATES = 30
/** 「最近加入」最多展示几张专辑卡 */
export const HOME_RECENT_ALBUM_LIMIT = 6

/** 收藏行的请求参数：与展示条数一致 */
export function favoritesQuery(): { limit: number } {
  return { limit: HOME_FAVORITE_LIMIT }
}

/** 「最近加入」的请求参数：按加入时间倒序，只取有界候选 */
export function recentAddedQuery(): SongQuery {
  return { sort: 'added_at', order: 'desc', limit: HOME_RECENT_ADDED_CANDIDATES }
}

/**
 * 从候选歌曲里挑出专辑卡（按 `album` 去重，无专辑信息的歌用歌名自己占一张卡）。
 * 顺序沿用候选顺序（即后端按加入时间倒序给的那一份）。
 */
export function pickRecentAlbums(songs: readonly Song[], limit = HOME_RECENT_ALBUM_LIMIT): Song[] {
  const seen = new Set<string>()
  const albums: Song[] = []
  for (const song of songs) {
    const key = song.album || song.title
    if (seen.has(key)) continue
    seen.add(key)
    albums.push(song)
    if (albums.length >= limit) break
  }
  return albums
}
