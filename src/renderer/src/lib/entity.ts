/**
 * 歌手页 / 专辑页的纯逻辑：专辑归组、曲目排序、时长汇总与截断文案。
 *
 * ★ 后端的 `Song` **没有音轨号字段**（见 shared/types.ts），所以「同一张专辑里的顺序」
 *   只能从标题与文件名里提取前导数字；提取不到就按标题排 —— 这套降级规则必须只有一份，
 *   否则歌手页的专辑横带、专辑页的曲目表、以后别处的复用会各自排出不同的顺序。
 * ★ 全是纯函数：不读 store、不碰 DOM，测试与实现在同一目录（`entity.test.ts`）。
 */

import type { Song } from '@shared/types'

import type { SongRow } from './dataset'
import { gradOf } from './grad-of'
import { sortSongs } from './row-sort'

/** 一张专辑在歌手页横带里的身份与摘要 */
export type AlbumGroup = {
  /** 专辑名原串（`''` = 没有专辑信息；导航时用它，不拿展示名） */
  name: string
  /** 展示名（空专辑落到「未知专辑」，不伪造也不隐藏这些歌） */
  label: string
  /** 专辑歌手：成员歌里第一个非空 artist（合辑不特殊处理，够用且可预期） */
  artist: string
  coverUrl: string | null
  /** 缺封面时的品牌渐变档（与列表行 / 卡片同一把键：专辑名） */
  grad: 'g1' | 'g2' | 'g3' | 'g4'
  /** 成员歌里第一个非零年份；全无则 0 */
  year: number
  /** 已按 compareTracks 排好序 */
  songs: Song[]
  count: number
  /** 总秒数 */
  duration: number
}

/** 缺专辑名时的展示口径（只影响展示，导航仍用空串） */
export const UNKNOWN_ALBUM = '未知专辑'

/** 从一段名字里取前导音轨号：`01 - x` / `2.x` / `3) x` / `4_x`，取不到给 null */
export function leadingTrackNo(raw: string): number | null {
  const name = raw.trim()
  if (!name) return null
  const m = /^(\d{1,3})(?=[\s\-._)\]])/.exec(name)
  if (!m) return null
  const n = Number(m[1])
  return Number.isFinite(n) && n > 0 ? n : null
}

/** 文件名（去目录、去扩展名）—— 标题没带号时退到磁盘文件名上找 */
function fileBase(filePath: string | null | undefined): string {
  if (!filePath) return ''
  const base = filePath.split(/[\\/]/).pop() ?? ''
  return base.replace(/\.[A-Za-z0-9]{1,5}$/, '')
}

/** 这首歌的音轨号（标题优先，其次文件名）；都没有给 null */
export function trackNo(song: Pick<Song, 'title' | 'file_path'>): number | null {
  return leadingTrackNo(song.title) ?? leadingTrackNo(fileBase(song.file_path))
}

/**
 * 同一张专辑里的曲目顺序：有号的按号（号小的在前），只有一边有号时**有号的在前**，
 * 都没号按标题（`zh` 排序，与曲库列表同一口径）。最终一律以标题兜底，保证结果稳定。
 */
export function compareTracks(a: Song, b: Song): number {
  const na = trackNo(a)
  const nb = trackNo(b)
  if (na !== null && nb !== null && na !== nb) return na - nb
  if (na !== null && nb === null) return -1
  if (na === null && nb !== null) return 1
  return a.title.localeCompare(b.title, 'zh')
}

/** 总秒数（后端 duration 是秒） */
export function totalDuration(songs: readonly Song[]): number {
  return songs.reduce((sum, song) => sum + (Number(song.duration) || 0), 0)
}

/** 时长文案：`1 小时 12 分` / `12 分钟` / `0 分钟`（不足一分钟但有时长的按 1 分钟算） */
export function durationText(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  if (total <= 0) return '0 分钟'
  const h = Math.floor(total / 3600)
  const m = Math.round((total % 3600) / 60)
  if (h > 0) return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`
  return `${Math.max(1, m)} 分钟`
}

/**
 * 列表被请求上限截断时的页脚说明（`''` = 没有截断，不写）。
 *
 * ★ 只用于**服务器来源**：本机来源是内存里过滤出来的，不存在「只拿了前 N 首」。
 */
export function truncatedNote(total: number, limit: number): string {
  if (!Number.isFinite(limit) || limit <= 0 || total <= limit) return ''
  return `仅显示前 ${limit} 首（共 ${total} 首）`
}

/** 成员歌里第一份可用封面（后端 cover_url / 抓取源封面），没有给 null */
export function pickCoverUrl(songs: readonly Song[]): string | null {
  for (const song of songs) {
    if (song.cover_url) return song.cover_url
    if (song.source_cover_url) return song.source_cover_url
  }
  return null
}

/**
 * 按专辑名归组（**不做任何过滤**：调用方传进来的那批歌就是这一页的全集）。
 *
 * 横带的顺序：有年份的按年份倒序（新的在前），没有年份的沉底，同档按专辑名。
 * 组内曲目按 `compareTracks` 排好，页面上不必再排一次。
 */
export function albumGroups(songs: readonly Song[]): AlbumGroup[] {
  const map = new Map<string, Song[]>()
  for (const song of songs) {
    const key = song.album ?? ''
    const list = map.get(key)
    if (list) list.push(song)
    else map.set(key, [song])
  }
  const groups: AlbumGroup[] = []
  for (const [name, members] of map) {
    const sorted = [...members].sort(compareTracks)
    groups.push({
      name,
      label: name || UNKNOWN_ALBUM,
      artist: sorted.find((song) => !!song.artist)?.artist ?? '',
      coverUrl: pickCoverUrl(sorted),
      grad: gradOf(name || UNKNOWN_ALBUM),
      year: sorted.find((song) => Number(song.year) > 0)?.year ?? 0,
      songs: sorted,
      count: sorted.length,
      duration: totalDuration(sorted)
    })
  }
  return groups.sort((a, b) => {
    if (a.year !== b.year) return b.year - a.year
    return a.label.localeCompare(b.label, 'zh')
  })
}

/** 专辑页的曲目表：同一张专辑的成员直接按音轨顺序排 */
export function albumTracks(songs: readonly Song[]): Song[] {
  return [...songs].sort(compareTracks)
}

/** 歌手页的歌曲列表：先按专辑（新专辑在前），同专辑内按音轨 */
export function artistTracks(songs: readonly Song[]): Song[] {
  const order = new Map<string, number>()
  albumGroups(songs).forEach((group, index) => order.set(group.name, index))
  return [...songs].sort((a, b) => {
    const oa = order.get(a.album ?? '') ?? Number.MAX_SAFE_INTEGER
    const ob = order.get(b.album ?? '') ?? Number.MAX_SAFE_INTEGER
    if (oa !== ob) return oa - ob
    return compareTracks(a, b)
  })
}

/**
 * 歌手页 / 专辑页的排序档位：**[主文案, 副说明]**。
 *
 * ★ 0 是「音轨顺序」而不是曲库那套的「加入时间」：这两页的默认语义就是
 *   「专辑 → 音轨」（`artistTracks` / `albumTracks` 已经排好），把默认换掉会让
 *   专辑页的曲目表当场变得不像一张专辑。
 * ★ 1..5 与 `row-sort.ts` 的 2..6 一一对应，不另写比较器。
 */
export const ENTITY_SORTS: readonly (readonly [string, string])[] = [
  ['音轨顺序', '专辑 · 音轨'],
  ['名称', 'A → Z'],
  ['歌手', 'A → Z'],
  ['专辑', 'A → Z'],
  ['时长', '长 → 短'],
  ['年份', '新 → 旧']
]

/**
 * 按档位重排展示行：0（及非法值）原样返回 —— 顺序由 `artistTracks` / `albumTracks` 保证；
 * 其余档位映射到 `sortSongs` 的 2..6。纯函数，不改入参。
 */
export function sortEntityRows<T extends SongRow>(rows: T[], idx: number): T[] {
  if (!Number.isFinite(idx) || idx <= 0) return rows
  const mapped = Math.min(Math.max(Math.trunc(idx) + 1, 2), 6)
  return sortSongs(rows, mapped)
}

/**
 * 展示行顺序 → 原始 Song 顺序（按 id 对回）。
 *
 * 「播放全部」必须与屏幕上看到的顺序一致：`rows` 是排过序的展示行，
 * 直接拿 `songs` 起播就会按相反的默认顺序放。对不上的行直接跳过
 * （排序期间数据被刷新掉的那几首，宁可少放也不放错）。
 */
export function orderSongsByRows<T extends { id: number }>(
  songs: readonly T[],
  rows: readonly { id: string }[]
): T[] {
  const byId = new Map(songs.map((song) => [String(song.id), song]))
  const out: T[] = []
  for (const row of rows) {
    const song = byId.get(row.id)
    if (song) out.push(song)
  }
  return out
}
