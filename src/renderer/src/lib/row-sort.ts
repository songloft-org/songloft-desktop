/**
 * 歌曲行的客户端排序（收藏列表、本地收件箱等本地重排的数据源）。
 *
 * 曲库 server 源不走这里 —— 真数据由后端 sort/order 参数排序（MusicPanes 的 SERVER_SORTS）。
 * 档位与 SORT_SETS.server 一一对应（全部歌曲列表页统一七档）：
 *   0 加入时间 早 → 晚（默认，asc） / 1 加入时间 晚 → 早（desc）
 *   2 名称 A → Z / 3 歌手 A → Z / 4 专辑 A → Z（zh locale）
 *   5 时长 长 → 短 / 6 年份 新 → 旧（无年份视为 0）
 *   缺 added_at 的行一律沉底（asc 视为 +∞、desc 视为 -∞）。
 *
 * 纯函数：不改变入参数组。
 */

import { sec } from './format'
import type { SongRow } from './dataset'

export function sortSongs<T extends SongRow>(songs: T[], idx: number): T[] {
  const sorted = songs.slice()
  if (idx === 1) {
    // 加入时间 晚 → 早（desc）：无 adAt 的行视为 -∞，沉底
    const ts = (r: SongRow) => (r.adAt ? Date.parse(r.adAt) : Number.NEGATIVE_INFINITY)
    sorted.sort((a, b) => ts(b) - ts(a))
  } else if (idx === 2) {
    sorted.sort((a, b) => (a.t || '').localeCompare(b.t || '', 'zh'))
  } else if (idx === 3) {
    sorted.sort((a, b) => (a.r || '').localeCompare(b.r || '', 'zh'))
  } else if (idx === 4) {
    sorted.sort((a, b) => (a.b || '').localeCompare(b.b || '', 'zh'))
  } else if (idx === 5) {
    sorted.sort((a, b) => sec(b.d) - sec(a.d))
  } else if (idx === 6) {
    sorted.sort((a, b) => (b.yr ?? 0) - (a.yr ?? 0))
  } else {
    // 加入时间 早 → 晚（默认档，asc）：无 adAt 的行视为 +∞，沉底
    const ts = (r: SongRow) => (r.adAt ? Date.parse(r.adAt) : Number.POSITIVE_INFINITY)
    sorted.sort((a, b) => ts(a) - ts(b))
  }
  return sorted
}
