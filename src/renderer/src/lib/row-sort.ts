/**
 * 歌曲行的客户端排序（收藏列表等本地重排的数据源）。
 *
 * 曲库 server 源不走这里 —— 真数据由后端 sort/order 参数排序（MusicPanes 的 SERVER_SORTS）。
 * 档位与 SORT_SETS.server 一一对应：
 *   0 最新加入（added_at 新 → 旧，缺时间沉底） / 1 最早加入（旧 → 新，缺时间排最后）
 *   2 时长 长 → 短 / 3 年份 新 → 旧（无年份视为 0）
 *
 * 纯函数：不改变入参数组。
 */

import { sec } from './format'
import type { SongRow } from './dataset'

export function sortSongs<T extends SongRow>(
  songs: T[],
  idx: number,
  kind: 'server' | 'local' = 'server'
): T[] {
  const sorted = songs.slice()
  if (kind === 'local') {
    if (idx === 1) sorted.sort((a, b) => sec(a.d) - sec(b.d))
    else if (idx === 2) sorted.sort((a, b) => (a.f || '').localeCompare(b.f || ''))
    else sorted.sort((a, b) => (a.t || '').localeCompare(b.t || '', 'zh'))
  } else {
    if (idx === 1) {
      // 最早加入：无 adAt 的行视为 +∞，永远排在有值的后面
      const ts = (r: SongRow) => (r.adAt ? Date.parse(r.adAt) : Number.POSITIVE_INFINITY)
      sorted.sort((a, b) => ts(a) - ts(b))
    } else if (idx === 2) {
      sorted.sort((a, b) => sec(b.d) - sec(a.d))
    } else if (idx === 3) {
      sorted.sort((a, b) => (b.yr ?? 0) - (a.yr ?? 0))
    } else {
      // 最新加入（默认档）：无 adAt 的行视为 -∞，沉底
      const ts = (r: SongRow) => (r.adAt ? Date.parse(r.adAt) : Number.NEGATIVE_INFINITY)
      sorted.sort((a, b) => ts(b) - ts(a))
    }
  }
  return sorted
}
