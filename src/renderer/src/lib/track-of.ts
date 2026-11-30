/**
 * 后端 `Song` → 展示用的 `Track`。
 *
 * ★ 一个映射、主形态与迷你形态共用：封面渐变的键、电台判据、封面 URL 的拼法这三处必须同源 ——
 *   各抄一份的话，迷你条与播放条会显示两种颜色的封面，而两边看着都对，只有并排摆着才看得出来。
 */

import type { Song } from '@shared/types'

import type { Track } from './data'
import { gradOf } from './grad-of'
import { rowDuration } from './song-row'

export function trackOf(song: Song): Track {
  return {
    title: song.title,
    artist: song.artist ?? '',
    album: song.album ?? '',
    duration: rowDuration(song.duration),
    // 封面渐变的键与电台列表同口径（radioToRow：gradOf(title || id)）——
    // 电台播放态时 RadioCover 直接吃这一格，三处封面必然同色
    cover: gradOf(song.title || String(song.id)),
    // 封面存原始值：媒体端点要 ?access_token=，由消费端的 CoverImg 统一解析（曲库同口径）
    coverUrl: song.cover_url || song.source_cover_url || undefined,
    // 电台播放态判据与播放核心的 isLive 一致（type=radio 或外链直播流）
    radio: song.type === 'radio' || song.is_live === true || undefined,
    // 视频出画只看后端声明（播放核心已按它拼 URL / 走 HLS 中继）
    video: song.is_video === true || undefined
  }
}
