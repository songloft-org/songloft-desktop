/**
 * 后端 `Song` → 曲库界面行（SongRow 形）的映射层。
 *
 * 曲库 UI（TrackRow / TrackCard / RadioList / 分面 / 文件夹）是原型的 1:1 移植，
 * 行字段都是设计稿的短名（t / r / b / f / d …）。接 API 阶段不重写这些组件，
 * 而是把后端模型在这里翻译成行 —— UI 结构零改动，数据换成真实的。
 *
 * ★ 纯函数，无副作用；字段缺失一律回退成界面说得过去的样子，不抛错。
 */

import type { Song as BackendSong } from '@shared/types'

import { formatDuration } from './format'
import { gradOf } from './grad-of'
import type { RadioRow, SongRow } from './dataset'

/** 曲库/收藏/最近播放的行：mock 数据的 Song 与它同构（见 lib/data.ts） */
export type LibraryRow = SongRow & { id: string; pt?: string }

/** 行时长文案：`04:32` / `1:04:32`（分钟补零，对齐设计稿；未知时长 `--:--`） */
export function rowDuration(seconds: number): string {
  // 只补 mm:ss 的分位；h:mm:ss 的时位保持不补零
  return formatDuration(seconds).replace(/^(\d):(\d\d)$/, (_, m: string, s: string) => `0${m}:${s}`)
}

/** 行格式文案：`MP3 320k`；无码率只留容器格式；电台行直接用流格式 */
export function rowFormat(song: Pick<BackendSong, 'format' | 'bit_rate' | 'is_live'>): string {
  const format = (song.format ?? '').trim().toUpperCase()
  if (song.is_live) return format || '直播'
  if (!format) return ''
  // swagger 口径 bit_rate 单位是 kbps；个别上游实现误发 bps 时这里兜一手
  const kbps = song.bit_rate > 4000 ? Math.round(song.bit_rate / 1000) : song.bit_rate
  return kbps > 0 ? `${format} ${kbps}k` : format
}

/** 行的「播放时间」列：`2026-11-21 08:12`（本地时区）；解析失败返回 undefined */
export function rowAddedAt(iso: string): string | undefined {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return undefined
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

/** 服务器曲库的一首歌 → 列表行 */
export function songToRow(song: BackendSong): LibraryRow {
  return {
    id: String(song.id),
    t: song.title || '未知歌曲',
    r: song.artist ?? '',
    b: song.album ?? '',
    // 有远程封面就带上原始值（cover_url 优先，没有再用源站封面；相对路径或绝对地址，
    // 渲染层经 buildCoverUrl 解析成带 access_token 的可用地址）。渐变 cv 仍是兜底。
    cv: gradOf(song.title || String(song.id)),
    cvUrl: song.cover_url || song.source_cover_url || undefined,
    gen: song.genre ?? undefined,
    lang: song.language ?? undefined,
    st: song.style ?? undefined,
    src: song.type === 'remote' ? 'net' : 'loc',
    f: rowFormat(song),
    d: rowDuration(song.duration),
    p: song.file_path ?? undefined,
    pt: rowAddedAt(song.added_at),
    // 排序要原始值：pt 是给人看的文案，比较得用 ISO/数值（songToRow 的行进客户端排序）
    adAt: song.added_at || undefined,
    yr: song.year || undefined,
    // 后端 Song 模型没有「隐藏」标记（隐藏=属于 hidden 歌单），行上不再造假徽章
    hid: undefined
  }
}

/** 电台（type=radio 的 Song）→ RadioList 行 */
export function radioToRow(song: BackendSong): RadioRow & { vid?: boolean } {
  return {
    songId: song.id,
    n: song.title || '未命名电台',
    url: song.source_url || song.url || '',
    fmt: song.format || '',
    br: song.bit_rate,
    live: song.is_live,
    cv: gradOf(song.title || String(song.id)),
    vid: song.is_video || undefined
  }
}
