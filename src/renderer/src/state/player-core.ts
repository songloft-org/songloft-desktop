/**
 * **播放核心**：一个模块级的媒体元素（`<video>`）+ zustand 状态。
 *
 * ★ 音频、队列、游标、歌词、音轨、音量全在这里，而它**不知道自己跑在哪个窗口里**：
 *   宿主只有一个主窗口（完整界面与迷你形态是它的两种样子），双击音频文件起的那一趟
 *   挂的是同一个 App。一首歌只能有一个媒体元素在放，见 state/usePlayer。
 *
 * ★ 于是这个模块里不许出现「主窗口才有的东西」：曲库、会话、页面路由、扩展 webview 一个
 *   都不碰（要用到的会话只经 resourceContext() 问一句「现在拿得到地址和 token 吗」，
 *   拿不到就按没有会话处理）。免登录与本地文件播放里它照样要能完整地放音频。
 *
 * 一个模块级的媒体元素 + zustand 状态，刻意不用 React 的 ref：
 * 切歌、切页面、抽屉开关都不该重建媒体元素（重建 = 断流 + 丢失缓冲）。
 *
 * ★ **视频电台（`is_video`）用的是同一颗元素**，见下面 `const audio` 那条注释 ——
 *   这里不存在「音频一路、视频一路」两套管线，也就没有对齐两路时间的问题。
 *
 * ★ 播放失败不是「立刻跳下一首」，而是**换一个音源**（重新向后端要一次地址）：坏的是那个
 *   音源，而找别的音源只有后端做得到（它才有插件、才有跨插件搜索）。客户端在这里只做两件
 *   事 —— 换一个带 `retry` 的地址（绕开浏览器缓存复用）、把话说在**播放条上**而不是弹 toast。
 *   底栏那一行如实汇报每一步（见 handlePlaybackFailure 与 loadingText）：
 *     起播                    → 「正在获取音源…」
 *     超时 / 报错             → 「播放失败，正在切换第 N 个音源…」（最多切 3 次）
 *     切满 3 个仍不出声       → 跳到下一首，重新走一遍
 *     连续 3 首都这样         → 红字「连续 3 首歌曲无法播放，终止播放」，不再自动往下跳
 *     播到一半没数据          → 「缓冲中…」
 *
 *   ★ 换源是**串行**的，同一时刻永远只有一次尝试在飞（见 SOURCE_SWITCH_BACKOFF_MS）：
 *     以前是「3s 一到就再要一次地址」，旧请求并不取消，四次尝试等于四个并行解析挤同一个
 *     插件 worker，越试越慢。现在改成「失败 → 等一段递增的时间（给后端后台换源留出落地的
 *     时间）→ 再要一次」，旧请求在换 src 的那一刻由浏览器中止；首次也给了足够长的预算
 *     （慢插件解析要 9 秒上下）。
 *
 * ★ **HLS 电台有两条输出通道**（见 state/hls-source）：Chromium 桌面版不支持
 *   `<audio>` 直接播 m3u8，所以 `.m3u8` 地址先交给 hls.js（MSE）；hls.js 这条路走不通
 *   （没有 MSE / 跨域 / 编码不受支持）时，下一次换源改请服务端用 ffmpeg 转一条 mp3 裸流
 *   （`radio_transcode=mp3`）。两条路都在换源链里，只是出口不同：
 *     第一次        → hls.js 自己解（不占服务端 CPU、音质原样）
 *     之后每一次    → 服务端转 mp3（只要能转就一定能放）
 *   环境没有 MSE 时第一次就直接走服务端，不白下载那几百 KB 的 hls.js。
 * ★ 视频 HLS 与外链 HLS 再额外走一层**主进程中继**（见 startSong 的 relayHls）：源站没有
 *   CORS 头时，hls.js 在渲染层一个字节也读不到，而主进程不受这一层限制。
 *
 * ★ **预热下一首**（见 state/song-prefetch）：起播成功后请后端把队列里的下一首提前解析 +
 *   下载 + 转码，下一次点播直接命中缓存。这与上面的重试是两件事：一个治「等太久」，一个
 *   治「等到了却是坏的」。
 * ★ 试满之前**不判死**（不写「无法播放」）：一次瞬时失败（直链过期 / 后端正在换源 / IO 抖动）
 *   很常见，切一两次往往就回来了；当场写「不可用」等于把一次抖动报成这首歌坏了。
 * ★ 元数据（封面 / 歌词 / 歌手 / 歌名）缺失的补齐**不在这个文件里**：它跟播放没有耦合
 *   （补齐到达时只换队列里那一个对象，不碰 audio），见 state/song-metadata.ts。
 *
 * 与 Flutter 端的对应关系：
 *   playMode           ↔ AppConstants.playModeLoop/Single/Random（那边的 playModeOrder —— 「顺序
 *                        播放，播完就停」—— 这里没有：本应用只有列表循环 / 单曲循环 / 随机三档，
 *                        老配置里存着 order 的话在 main/store.ts 那一层就被换成合法值了）
 *   order/cursor       ↔ 随机模式下的洗牌序列（原实现是 play_queue）
 *   reportedPlayed     ↔ POST /api/v1/songs/{id}/played
 *   mediaSession       ↔ audio_service / MPRIS（桌面端由 Chromium 直接接 MPRIS）
 */

import { create } from 'zustand'

import { SESSION_QUEUE_LIMIT, type AppSettings } from '@shared/ipc'
import type { PlayMode, PlaybackContext, Song } from '@shared/types'
import { getLyric, getSong, getSongsBatch, reportPlayed } from '@/api/endpoints'
import { rememberLocalPath } from '@shared/local-file'
import { fetchCoverAccentFor } from '@/lib/accent'
import { parseLyrics, type ParsedLyric } from '@shared/lyric'
import { filled, mergeMetadata, songCoverUrl } from '@shared/metadata'
import { buildCoverUrl, buildSongUrl, prefetchSongPath } from '@/lib/url'
import { displayArtist } from '@/lib/format'
import {
  classifyPlayRejection,
  decideAfterFailure,
  describeMediaError,
  isCurrentSourceError,
  loadingText,
  MAX_CONSECUTIVE_FAILURES,
  sourceSwitchBackoffFor,
  sourceTimeoutFor
} from './playback-policy'
import { orderForMode } from './play-order'
import {
  mergeRestoredQueue,
  restoreQueueRequests,
  type RestoredQueueState
} from '@/lib/queue-restore'
import { appendToQueue, insertNextToQueue, removeQueueIndexes } from './queue-ops'
import { resourceContext, useAuth } from './useAuth'
import { getLocalLyric } from './local-lyrics'
import { songInfoOf, useSongInfo } from './song-info'
import { useSettings } from './useSettings'
import { resetPrefetch, schedulePrefetch } from './song-prefetch'
import { hlsChannel, isHlsUrl, supportsHls } from './hls-source'

const EMPTY_LYRIC: ParsedLyric = { lines: [], synced: false, meta: {}, offset: 0 }

export interface PlayerState {
  queue: Song[]
  /** 播放顺序：非随机模式下是 0..n-1，随机模式下是洗牌后的下标序列 */
  order: number[]
  /** order 内的游标；-1 表示还没开始播 */
  cursor: number
  playing: boolean
  buffering: boolean
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  playMode: PlayMode
  /** 真的放不出来 / 已终止播放（底栏用红字） */
  error: string | null
  /**
   * 正在做的那件事（进度性的话，底栏用链接色）：「正在获取音源…」「播放失败，正在切换第 2 个
   * 音源…」「缓冲中…」。与 `error` 分开是因为这两件事的语气不同 —— 这一格不该把「还在努力」
   * 报成「这歌坏了」，见 hooks/useNowPlayingStatus。
   */
  status: string | null
  lyrics: ParsedLyric
  lyricsLoading: boolean
  lyricFailed: boolean
  /** 音轨列表（>1 时界面显示原伴唱切换） */
  tracks: { index: number; title: string | null; language: string | null }[]
  activeTrack: number
  context: PlaybackContext | null

  currentSong: () => Song | null
  playSongs: (songs: Song[], startIndex?: number, context?: PlaybackContext | null) => Promise<void>
  playSong: (song: Song, context?: PlaybackContext | null) => Promise<void>
  toggle: () => Promise<void>
  pause: () => void
  /**
   * 把**当前这一首**在本机重新载入到 `position`（`autoplay` 决定载入后是否立刻出声）。
   *
   * 「取消投送」用它接着上一路继续：队列、游标、播放模式一个字都不动 —— 它不是一次新的播放。
   */
  resumeLocal: (position: number, autoplay: boolean) => Promise<void>
  next: (auto?: boolean) => Promise<void>
  previous: () => Promise<void>
  seek: (seconds: number) => void
  seekBy: (delta: number) => void
  setVolume: (volume: number) => void
  /** 立刻把当前音量写盘（拖动结束/窗口关闭前用），并取消尚未执行的合并写 */
  flushVolume: () => void
  toggleMute: () => void
  cyclePlayMode: () => void
  setPlayMode: (mode: PlayMode) => void
  addToQueue: (songs: Song[], position?: 'end' | 'next') => void
  removeFromQueue: (indexes: number[]) => void
  moveInQueue: (from: number, to: number) => void
  clearQueue: () => void
  jumpTo: (index: number) => Promise<void>
  setActiveTrack: (track: number) => Promise<void>
  /**
   * 把一份**现成的队列**摆回去：重建 order、置暂停态、预载音频、拉歌词。
   *
   * ★ 会话恢复的唯一入口（在线队列按 id 反查、本机文件按路径重建，都是先拿到 `songs`
   *   再走这里）：两条恢复路径各自写一遍「重建 order / 置暂停 / 预载」，迟早会漂。
   * `index` 是**队列下标**（`songs` 里的位置）；-1 = 上次没有正在听的那一首，
   * 队列照摆、游标留空。
   * `position` = 上次听到的位置（配 songId 一起给）：只有它对应的正是当前这一首才采纳。
   */
  restoreQueue: (
    songs: Song[],
    index: number,
    context: PlaybackContext | null,
    position?: { songId: number; seconds: number } | null
  ) => void
  restoreLastQueue: () => Promise<void>
  /** 重新拉一次当前歌曲的歌词（歌词加载失败时界面上的「重试」） */
  reloadLyrics: () => Promise<void>
  /** 重取「正在播放」那一首的元数据（曲库扫描 / 刷新元数据之后由 useLibrary 调） */
  refreshCurrentSong: () => Promise<void>
}

/**
 * 那颗媒体元素 —— 是 `<video>`，不是 `<audio>`。
 *
 * ★ 为什么：视频电台要出画面，而画面只能由**正在出声的那个元素**渲染。另起一个 `<video>`
 *   再对齐 `currentTime` 会漂（原版 Web 端「静音 video + just_audio」那种双元素方案正是
 *   踩过这个，后来改回单元素同时出音出画，见 songloft-player 的 audio_service 与
 *   web_video_view_web）。
 * ★ `HTMLVideoElement` 是 `HTMLAudioElement` 的父集：不显示画面时它就是一颗看不见的
 *   audio（Chromium 里两者本来就是同一套实现），所以音频那条路一个字节都不用改。
 * ★ 它**不插在 DOM 里**：音频歌曲全程如此；视频歌曲只在满窗播放器打开时由
 *   components/VideoStage 把它 appendChild 进去，收起时 remove —— 离开 DOM 不会暂停播放，
 *   所以「收起满窗 = 只停画面，不停声音」是天然的。
 * ★ 变量名仍叫 `audio`：下面几十处调用与「正在出声的东西」这个语义都指它，改名的收益为零。
 */
const audio = document.createElement('video')
audio.preload = 'auto'
// 桌面端没有「内联播放」这回事，但移动/嵌入式 webview 里不设它会被要求全屏接管
audio.playsInline = true

/**
 * 媒体元素的「家」：一个常驻文档的离屏容器。
 *
 * ★ 为什么必须留一个家、而不是收起满窗时 `remove()`：`<video>` 被移出文档时 Chromium 会
 *   **暂停**它（实测：remove 之后 paused=true、currentTime 不再前进）。而收起满窗只该停
 *   画面、不该停声音 —— 所以收起是「挪回离屏容器」。同一文档内换父节点不会中断播放
 *   （实测照旧推进），这也是唯二不打断它的搬运方式。
 * ★ 它常驻且不挡事：2×2 像素、透明、不吃鼠标（见 styles/base.css 的 .media-holder）。
 */
const mediaHolder = document.createElement('div')
mediaHolder.className = 'media-holder'
;(document.body ?? document.documentElement).appendChild(mediaHolder)
mediaHolder.appendChild(audio)

/** 那颗媒体元素（只有 VideoStage 需要：把画面挂到界面上，见 components/VideoStage） */
export function mediaElement(): HTMLVideoElement {
  return audio
}

/** 把画面挪回离屏容器（收起满窗时）—— 不是 remove，见 mediaHolder 的说明 */
export function parkMediaElement(): void {
  mediaHolder.appendChild(audio)
}

/**
 * 「投送」通道。
 *
 * ★ 为什么把投送接进播放核心，而不是在界面层分流：底栏、满窗播放、迷你窗、托盘、
 *   媒体键读的都是这一个 store。投送时那一套控件要照常可用（暂停 / 下一首 / 进度），
 *   唯一不同的是**声音从哪出**。所以这里只换「输出通道」，队列、游标、歌词、
 *   播放模式全部照旧 —— 换歌还是走 step() → startSong()，只是最后一步由音箱来做。
 *
 * ★ 由 state/dlna.ts 在模块加载后注册，没投送时它是 null，走原来的本地播放路径。
 *   反过来 player-core **不 import** 投送模块（投送要 import 它），这条依赖是单向的。
 */
export interface CastBridge {
  /** 把这一首推给设备（失败由实现方报错并写 status/error） */
  load(song: Song, ctx: PlaybackContext | null): Promise<void>
  play(): void
  pause(): void
  seek(seconds: number): void
  /** 可选：设备支持 RenderingControl 时，底栏那根音量滑条控的是设备音量（0~100） */
  volume?(volume: number): void
}

/**
 * 起播时的一些额外要求 —— 只有「本机 ↔ 投送」互切会用到（见 resumeLocal）。
 */
interface StartOptions {
  /** 从第几秒开始（缺省 0）。切投送 / 取消投送时用它接上进度，别从头再来 */
  startAt?: number
  /**
   * 载入后是否立刻出声（缺省 true）。
   *
   * 传 false = **暂停着载入**：把这一首摆到 `startAt` 处、让进度条与歌词都对，
   * 但不调 play() —— 用在「切换前后本来就是暂停」的时候，状态要一致。
   */
  autoplay?: boolean
  /**
   * 是否把这一次算作「一次收听」（写播放历史 / 最近播放），缺省 true。
   *
   * 传 false = 这只是**同一个出口换了个人**（取消投送、声音回到本机），不该在历史里
   * 又记一条 —— 那一首在投送开始时已经记过了。
   */
  account?: boolean
}

let castBridge: CastBridge | null = null

/** 注册 / 注销投送通道（null = 回到本地播放）。由 state/dlna.ts 调用。 */
export function setCastBridge(bridge: CastBridge | null): void {
  castBridge = bridge
}

/**
 * 本机 `<audio>` 上现在挂着哪一首（-1 = 什么都没挂）。
 *
 * ★ 投送期间 audio **不带 src**，但它上面可能还留着投送前那一首。取消投送后如果直接
 *   `audio.play()`，响起来的是**那首旧歌**——所以取消投送时要调一次 unloadLocalAudio()，
 *   而 toggle 在「本机还没载入这一首」时重新走一遍 startSong。
 */
let loadedSongId = -1
/** 在线队列恢复的代次：新一轮播放/队列结构变化会使旧批次的合并资格失效 */
let queueRestoreGeneration = 0

/** 卸掉本机音频（取消投送时用）：之后再点播放会重新加载当前这一首。 */
export function unloadLocalAudio(): void {
  // 在途的那一次加载（HLS 要先 import）作废：它回来时不该再往 audio 上挂东西
  loadToken += 1
  hlsChannel.stop()
  loadedSongId = -1
  expectedSrc = ''
  audio.removeAttribute('src')
  audio.load()
}

/**
 * 把本机这一路输出恢复到一份快照（音量 + 静音）。**取消投送时用。**
 *
 * ★ 为什么不能只改 store 里的 `volume`：投送期间有三处「本机那一份」被换掉/晾着，
 *   少还原一处就会出现「滑条显示 60%、实际没声 / 一按播放又跳回去」：
 *     · `audio` 元素本身（真正出声的那一个，它的 `muted` 这一位投送期间没人碰过，
 *        仍然是投送前的值 —— 但 store 那边被投送写成了 false）；
 *     · store（底栏、满窗播放、迷你条、托盘、媒体键读的都是它）；
 *     · 设置（`startSong` 起播时按它给 `audio.volume` 赋值，见下面那条说明）。
 * ★ 立刻落盘，不走 400ms 的合并写：紧接着的一次起播会读这个值，晚一步就会按旧值
 *   赋给 `audio.volume`，听到的音量与滑条显示的当场不一致。
 */
export function restoreLocalOutput(snapshot: { volume: number; muted: boolean }): void {
  const volume = Math.max(0, Math.min(1, snapshot.volume))
  audio.volume = volume
  audio.muted = snapshot.muted
  playerCore.setState({ volume, muted: snapshot.muted })
  scheduleVolumePersist(volume, true)
}

/* ─────────────────────── 歌词缓存 ─────────────────────── */

const lyricCache = new Map<string, ParsedLyric>()

function lyricCacheKey(song: Song): string {
  return `${song.id}:${song.updated_at}`
}

/** 解析本地补全文本（local-lyrics 那份），有内容才进缓存 */
function parseLocalLyric(text: string, key: string): ParsedLyric {
  const parsed = parseLyrics({ lyric: text })
  if (parsed.lines.length > 0) lyricCache.set(key, parsed)
  return parsed
}

async function loadLyrics(song: Song): Promise<{ parsed: ParsedLyric; failed: boolean }> {
  const key = lyricCacheKey(song)
  const cached = lyricCache.get(key)
  if (cached) return { parsed: cached, failed: false }

  /*
   * 本地歌词文本（不落盘、按 id 记）：本地文件（id 为负）的内嵌/同名歌词，以及
   * 远程补全写进来的 LRCLIB 文本（服务器歌没有歌词来源时才写，见 song-metadata）。
   * ★ 优先级是**服务器 > 远程**：服务器自己的歌词（lyric_url / 本地档按需现取的那条
   *   端点）先问，问不到才退到这里 —— 所以服务器歌的兜底在下面后端分支里，不在这里。
   */
  const localText = getLocalLyric(song.id)

  /*
   * 双击打开的本地文件（id 为负）不在曲库里，问后端只会白跑一趟失败的请求；
   * 歌词只可能来自上面那份本地文本。
   */
  if (song.id < 0) {
    if (localText) return { parsed: parseLocalLyric(localText, key), failed: false }
    return { parsed: EMPTY_LYRIC, failed: false }
  }

  /*
   * 服务器歌：有歌词来源（lyric_url）或属于服务端本地档（歌词按需现取的那条端点）
   * 才问后端。后端返回空 / 挂掉时**退到本地补全文本** —— 服务器的本地档没扫出歌词
   * 是常态（见 main/local-metadata 与曲库列表里那批占位封面），此时大屏不该跟着空着。
   */
  // 免登录（只听本地文件）时拿不到 client 就不问，而不是让 requireClient 抛
  const client = useAuth.getState().client

  if (client && (filled(song.lyric_url) || song.type === 'local')) {
    try {
      const payload = await getLyric(client, song.id)
      const parsed = parseLyrics({
        lyric: payload.lyric ?? '',
        tlyric: payload.tlyric ?? '',
        rlyric: payload.rlyric ?? '',
        lxlyric: payload.lxlyric ?? ''
      })
      if (parsed.lines.length > 0) {
        lyricCache.set(key, parsed)
        return { parsed, failed: false }
      }
      // 服务器这首确实没词 → 落到下面的本地文本兜底
    } catch {
      // 后端挂了 / 这一首没有：有本地文本就用它；连它也没有才算失败（界面有「重试」）
      if (!localText) return { parsed: EMPTY_LYRIC, failed: true }
    }
  }

  if (localText) return { parsed: parseLocalLyric(localText, key), failed: false }
  return { parsed: EMPTY_LYRIC, failed: false }
}

/* ─────────────────────── 最近播放（本地）─────────────────────── */

function rememberRecent(songId: number): void {
  const { settings, patch } = useSettings.getState()
  const next = [songId, ...settings.recentSongIds.filter((id) => id !== songId)].slice(0, 200)
  void patch({ recentSongIds: next })
}

/** 本地文件（id 为负）出声后记路径：与服务器歌曲的最近播放分开存，互不污染 */
function rememberLocalRecent(song: Song): void {
  if (song.id >= 0 || !song.file_path) return
  const { settings, patch } = useSettings.getState()
  void patch({ recentLocalPaths: rememberLocalPath(settings.recentLocalPaths, song.file_path) })
}

/* ─────────────────────── 系统媒体控件 ─────────────────────── */

function updateMediaSession(song: Song, playing: boolean): void {
  if (!('mediaSession' in navigator)) return
  const ctx = resourceContext()
  // 封面走后端出图，缺了就退到原始音源封面（见 shared/metadata 的 songCoverUrl）
  const cover = buildCoverUrl(songCoverUrl(song), ctx, 512)
  navigator.mediaSession.metadata = new MediaMetadata({
    title: song.title,
    artist: displayArtist(song.artist),
    album: song.album ?? '',
    artwork: cover ? [{ src: cover, sizes: '512x512', type: 'image/jpeg' }] : []
  })
  navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
}

/**
 * 现在这一首是不是直播。
 *
 * ★ 直播没有「整首时长」这回事：裸流的 `audio.duration` 是 Infinity，而 HLS 走 MSE 时
 *   Chromium 给的是一个**随缓冲增长**的有限值（6s → 9s → 12s…），照实写进界面就成了
 *   「0:11 / 0:18」——看着像一个只有 18 秒的曲子。所以直播一律按 0 处理（底栏显示 --:--）。
 */
function isLiveNow(): boolean {
  const song = playerCore.getState().currentSong()
  return song?.type === 'radio' || song?.is_live === true
}

function updatePositionState(): void {
  if (
    !('mediaSession' in navigator) ||
    typeof navigator.mediaSession.setPositionState !== 'function'
  )
    return
  // 直播没有位置可言：报一个假的 duration 会让 MPRIS / 系统媒体控件的进度条乱跳
  if (isLiveNow()) return
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return
  try {
    navigator.mediaSession.setPositionState({
      duration: audio.duration,
      position: Math.min(audio.currentTime, audio.duration),
      playbackRate: audio.playbackRate
    })
  } catch {
    /* 某些状态下 Chromium 会拒绝，忽略即可 */
  }
}

/* ──────────────────── 音量落盘（合并写） ──────────────────── */

/**
 * 音量的变化形态是「持续连发」：拖音量条每个 pointermove 一次，按住 ↑/↓ 会随按键重复连发。
 * 而每次写盘要走 IPC + 主进程的 `writeFileSync` + `renameSync`（整份 JSON，同步 I/O），
 * 拖一次音量条就是几十次全量落盘，主进程会被拖住。这里把连续改动合并成
 * 「静默 400ms 后的一跳」；拖动结束时再显式 flush，保证最后一次值不会只留在内存里。
 */
const VOLUME_PERSIST_DEBOUNCE_MS = 400
let volumePersistTimer: ReturnType<typeof setTimeout> | null = null

function scheduleVolumePersist(volume: number, immediate = false): void {
  if (volumePersistTimer) {
    clearTimeout(volumePersistTimer)
    volumePersistTimer = null
  }
  if (immediate) {
    void useSettings.getState().patch({ volume })
    return
  }
  volumePersistTimer = setTimeout(() => {
    volumePersistTimer = null
    void useSettings.getState().patch({ volume })
  }, VOLUME_PERSIST_DEBOUNCE_MS)
}

/* ─────────────────────── store ─────────────────────── */

/*
 * 换源的记账（模块级，不进 store）：
 *
 *   · `currentAttempt` —— 这一次收听正在试**第几个音源**（0 = 首次要来的那个）。error 事件与
 *     超时定时器都只注册一次，它们要读的正是「此刻在第几个音源上」；
 *   · `expectedSrc` —— 此刻期望在放哪一个地址。换源时旧地址的 error 可能迟到（浏览器对
 *     「换了 src 之后旧资源报错」没有约定），拿它做闸门，免得把旧地址的失败算到新地址头上
 *     ——那会表现为「刚换到新地址就立刻又切一次」（连切两次、白白切掉一个音源）；
 *   · `requestedTrack` —— 用户点「伴奏」选中的那条音轨。换源要**停在这条轨上**，不能
 *     悄悄退回原唱；undefined = 交给后端决定默认轨（换一首歌就归位）。
 *   · `accountedSong` —— 这一次收听（首次 + 它的所有换源）已经记过账了没有。换源会重跑一遍
 *     startSong 的成功路径，不拦一下的话一次收听会往服务端报好几次播放。
 *     ★ 空值用 NaN 不用 -1：本地文件的 id 本身就是负数（路径散列取负，可能是 -1），
 *       用 -1 当「没记账」会把那一首的播放记录永远吞掉。
 *   · `consecutiveFailures` —— 连续几首「切满仍不出声」。这已经不是某一首歌的问题了
 *     （后端不可达 / 音源全挂），再往下跳只是把队列刷完、把错误刷掉。
 *   · `sourceTimer` —— 「起播后多久还没出声」的那一下。换歌 / 清队列要把它撤掉，否则会往
 *     新歌头上补一刀。
 *   · `pendingSwitch` —— 已经安排了、但还没到点的换源（退避期间）。它同时充当**串行闸**：
 *     同一首歌的一轮里只允许有一个「待发生」的换源，迟到的错误不再叠加第二次。
 */
let currentAttempt = 0
let expectedSrc = ''
let requestedTrack: number | undefined
let accountedSong = Number.NaN
let consecutiveFailures = 0
let sourceTimer: number | null = null
let pendingSwitch: { songId: number; attempt: number; timer: number } | null = null
/**
 * 「当前这一次加载」的世代号。
 *
 * ★ HLS 让换源变成**异步**的（要先动态 import hls.js），await 期间用户完全可能已经切歌 /
 *   清空队列。回来的那一趟不该再去碰 audio —— 否则它会把新歌的地址覆盖成旧歌的。
 */
let loadToken = 0

/**
 * 正在换源的那一瞬。
 *
 * ★ hls.js 的 `destroy()` 会摘掉 media 上的地址，浏览器随后补一个 `pause` 事件。那不是
 *   用户按的暂停 —— 它会把刚摆好的「正在获取音源… / 正在切换第 N 个音源…」连同加载态
 *   一起收掉，于是底栏在最该说话的时候是空白。换源期间只认 `playing: false` 这一位。
 */
let switchingSource = false

/*
 * 起播时限、换源退避、最多换几次、连续几首终止 —— 全在 state/playback-policy.ts，
 * 与这里的接线分开（那几条是「数字与顺序」，错了不报错，值得被单测钉住）。
 */

/**
 * 这一首要不要走 HLS 通道。
 *
 * 判据只看后端给的那条播放地址：HLS 电台的 `song.url` 被刻意写成
 * `/api/v1/songs/{id}/play.m3u8`（songloft 的 `Song.PlaybackURL()`，为原生播放器按后缀
 * 识别媒体类型而加），所以客户端不必再猜 type / format。
 */
function isHlsSong(song: Song): boolean {
  return isHlsUrl(song.url ?? song.source_url ?? '')
}

function clearSourceTimer(): void {
  if (sourceTimer !== null) {
    window.clearTimeout(sourceTimer)
    sourceTimer = null
  }
}

function cancelPendingSwitch(): void {
  if (pendingSwitch === null) return
  window.clearTimeout(pendingSwitch.timer)
  pendingSwitch = null
}

export const playerCore = create<PlayerState>((set, get) => {
  /**
   * 给「这一次尝试」上表：预算内还没出声就算这个音源不行（判据是 `playing`，不是 `canplay`
   * ——有数据不等于真的响起来了）。
   *
   * ★ 预算按「第几次尝试」与「是不是本地文件」区分，见 sourceTimeoutFor。首次给得最宽：
   *   慢插件解析本来就要 9 秒上下，早先的 3 秒只会把它判死。
   * ★ 出声（playing 事件）与失败（error 事件 / play() 被拒）都会把它撤掉，这里只是兜底，
   *   以及覆盖「请求一直挂着、什么都不发生」的那一种。
   */
  /**
   * 一次收听「记账」：上报播放历史 / 记进最近播放 / 给下一首预热。
   *
   * ★ 一次收听只记一次：首次失败、重试才出声时，成功的是第二次调用，账要记在这一次上；
   *   反过来，能出声之后又重试（不该发生，但真发生了也别重复报）。
   * ★ 上报只对**曲库里的歌**成立，两个条件缺一不可：有会话（没登录时后端不认识我们）、
   *   id 为正（本地文件 id 是负的，拿负数去问后端只会 404）。本地文件另记路径到
   *   `recentLocalPaths`，与曲库歌曲的最近播放分开，免得反查后端得到「已从曲库删除」。
   * ★ 投送路径也调它：投送是一次真实的收听，只是声音不从本机出。
   * ★ 电台 / 直播（type=radio 或 is_live）只上报、不进最近播放：直播没有「这一首听完了」
   *   的概念，混进「最近播放」反查列表只会占位。判定口径同 isLiveNow() / track-of。
   */
  function markPlayed(song: Song, ctx: PlaybackContext | null): void {
    if (accountedSong === song.id) return
    accountedSong = song.id
    // 真的响了就说明这一轮不是「整条路都断了」，连续失败与换源次数都重新开始
    consecutiveFailures = 0
    currentAttempt = 0
    const live = song.type === 'radio' || song.is_live === true
    const client = useAuth.getState().client
    if (client && song.id > 0) {
      void reportPlayed(client, song.id, { type: 'play', context: ctx }).catch(() => undefined)
      if (!live) rememberRecent(song.id)
    } else {
      rememberLocalRecent(song)
    }
    // 这一首已经有出声的路了，才轮到「让下一首别再等」—— 失败/换源途中不预热，免得雪上加霜
    prefetchUpcoming()
  }

  function armSourceTimer(song: Song, attempt: number): void {
    clearSourceTimer()
    sourceTimer = window.setTimeout(
      () => {
        sourceTimer = null
        // 等待期间换了歌 / 清了队列：这一刀不该补到别人头上
        if (get().currentSong()?.id !== song.id) return
        if (get().playing) return
        handlePlaybackFailure(song, '音源响应超时')
      },
      sourceTimeoutFor(song, attempt)
    )
  }

  /**
   * 把一条播放地址挂到 audio 上 —— HLS 走 hls.js（MSE），其余直接设 `src`。
   *
   * `asHls` 由调用方决定，而不是从这里看 URL 后缀：服务端转码的回落地址同样以 `.m3u8`
   * 结尾（`/songs/{id}/play.m3u8?radio_transcode=mp3`），只看后缀会把它又塞回 hls.js。
   *
   * ★ 这里是**唯一**写 `audio.src` / `expectedSrc` 的地方（另一处是恢复会话时的预载，
   *   它只为普通歌曲服务，见 restoreQueue）：HLS 模式下 `audio.src` 归 hls.js 管，
   *   两边各写一遍必然会互相覆盖。
   *
   * `relay` = 这条 m3u8 交给主进程代取（源站没有 CORS 时唯一的活路，见 shared/hls-relay）。
   */
  async function applySource(
    song: Song,
    url: string,
    asHls: boolean,
    relay = false
  ): Promise<void> {
    // 见 switchingSource：这一小段里浏览器补的 pause 事件不该把加载提示收掉
    switchingSource = true
    try {
      if (asHls) {
        const taken = await hlsChannel.load(
          audio,
          url,
          (_failure, detail) => {
            // 迟到的失败（用户已经切歌）：不该算到新歌头上
            if (get().currentSong()?.id !== song.id) return
            handlePlaybackFailure(song, detail)
          },
          { relay }
        )
        if (taken) {
          /*
           * HLS 模式下 audio.src 是 MSE 给的 blob:，与逻辑地址比不出东西 —— 清空「期望地址」，
           * error 事件那边的比较会靠 hlsChannel.isActive() 跳过。
           */
          expectedSrc = ''
          return
        }
        // 环境干不了（没有 MSE / 包没加载下来）：落到下面那条普通路径，失败后由换源链转服务端
      }
      hlsChannel.stop()
      audio.src = url
      // 读回来的是 DOM 解析过的绝对地址 —— 与 error 事件里的 audio.src 才是同一口径
      expectedSrc = audio.src
    } finally {
      switchingSource = false
    }
  }

  /**
   * 真正把某首歌灌进 audio 元素。
   *
   * `attempt` 是「这首歌正在试第几个音源」（0 = 首次）。报错或超时由 handlePlaybackFailure
   * 安排下一次尝试（退避后），切满仍不出声才跳到下一首。
   */
  async function startSong(
    song: Song,
    ctx: PlaybackContext | null,
    attempt = 0,
    options: StartOptions = {}
  ): Promise<void> {
    /*
     * ★ 投送模式：这一声不由本机的 <audio> 出，而是让局域网里的音箱自己去拉流。
     *   队列、游标、歌词、播放模式一律照旧 —— 所以「下一首 / 上一首 / 播完自动推进」
     *   一行都不用改，它们仍然走 step() → startSong()，只是最后这一步换了出口。
     *
     * 不设 audio.src 也不调 play()：投送期间本机应当彻底不出声，而换 src 会让
     * Chromium 去拉一遍同一份音频（白占带宽，还可能与音箱抢后端转码名额）。
     */
    if (castBridge) {
      clearSourceTimer()
      cancelPendingSwitch()
      // 投送时本机彻底不出声：HLS 通道也要摘掉，否则 hls.js 会继续替我们拉切片
      loadToken += 1
      hlsChannel.stop()
      requestedTrack = undefined
      accountedSong = Number.NaN
      set({
        error: null,
        status: null,
        buffering: false,
        context: ctx,
        currentTime: 0,
        duration: song.duration > 0 ? song.duration : 0,
        lyrics: EMPTY_LYRIC,
        lyricsLoading: true,
        lyricFailed: false,
        // 音轨切换要重新投送一次（设备拿的是另一条流的地址），底栏那颗选择器先收起来
        tracks: [],
        activeTrack: -1
      })
      void loadLyrics(song).then(({ parsed, failed }) => {
        if (get().currentSong()?.id !== song.id) return
        set({ lyrics: parsed, lyricsLoading: false, lyricFailed: failed })
      })
      await castBridge.load(song, ctx)
      markPlayed(song, ctx)
      return
    }

    const settings = useSettings.getState().settings
    /*
     * 「接着上一路放」的两个参数（只有本机 ↔ 投送互切会传）：
     *   startAt —— 从第几秒开始，别从头；
     *   autoplay —— 载入后是否立刻出声；false 表示只把位置摆好（切换前本来就是暂停）。
     */
    const startAt = Math.max(0, options.startAt ?? 0)
    const autoplay = options.autoplay !== false
    clearSourceTimer()
    // 真的开始新一次加载了：上一轮安排过的换源（如果有）作废
    cancelPendingSwitch()
    // 首次尝试 = 一次新的收听：上一首选的音轨、上一次的记账都在这时归位
    if (attempt === 0) {
      requestedTrack = undefined
      // 「换个出口继续」不算新的一次收听：不重置记账，历史里就不会为同一首再记一条
      if (options.account !== false) accountedSong = Number.NaN
      /*
       * 一旦真的走 startSong，恢复会话时留下的那个位置就已经用完（或者压根不该再用）：
       * 清掉它，免得用户切走再切回来时被一条陈旧的进度顶掉。
       */
      pendingRestorePosition = null
    }
    /*
     * ★ 电台 HLS 的两条路（见文件头）：第一次交给 hls.js 自己解；之后（hls.js 已经失败过）
     *   改请服务端转一条 mp3 裸流。环境没有 MSE 时第一次就直接走服务端 —— 反正 hls.js
     *   也放不出来，不必白下载那几百 KB。
     * ★ 只有后端自己的播放地址能这么回落（`/songs/{id}/play…`，相对路径）：外链 HLS 后端
     *   不参与转发，只能一直用客户端这条通道（见 lib/url 的 transcodes 判断）。
     */
    const hlsSong = isHlsSong(song)
    const servedByBackend = (song.url ?? song.source_url ?? '').startsWith('/')
    /*
     * ★ 视频歌曲**不做**服务端转码回落：`radio_transcode` 那条链写死 `-vn`，回落进去
     *   等于把画面永久扔掉，而用户点开的就是画面（与 Flutter 端一致 —— 那边也没有
     *   「视频失败就退回纯音频」的分支）。解不开就按换源重试，试满如实报错。
     */
    const radioTranscode =
      hlsSong && servedByBackend && !song.is_video && (!supportsHls() || attempt > 0)
    /*
     * ★ 这条 m3u8 要不要**交给主进程代取**（见 shared/hls-relay）：两种源必要：
     *   · **视频** —— 后端 `?media=video` 对电台/外链是 302 到源站，最终那份播放列表的
     *     响应头由源站说了算；源站不给 CORS 时 hls.js 一个字节也读不到，而 `<video src>`
     *     不受这一层限制（这也解释了「mp4 视频一直正常、只有 HLS 坏」）。
     *   · **外链 HLS** —— 后端根本不参与转发，直连只能撞跨域；中继还能顺手带上本机的网络
     *     通路（与渲染层同一个会话），两种运行方式下行为一致。
     * 后端自己的地址（`/songs/{id}/play…`）**不走**：那份响应本来就带放行头，直连更短。
     */
    const relayHls = hlsSong && (song.is_video || !servedByBackend)
    const url = buildSongUrl(song, resourceContext(), {
      // 视频只带 media=video：其它参数都会让后端走 `-vn` 转码，画面就没了（见 lib/url）
      mediaVideo: song.is_video,
      quality: settings.quality,
      normalize: settings.volumeNormalize,
      track: requestedTrack,
      // 换源时换一个地址：绕开浏览器对同一 URL 的缓存复用，确保真的重新去后端解析一次
      retry: attempt,
      radioTranscode
    })
    if (!url) {
      set({ error: '这首歌没有可播放的地址', status: null, buffering: false, playing: false })
      return
    }

    currentAttempt = attempt

    set({
      error: null,
      /*
       * ★ 一按下去就说清在做什么，不等超时到点：用户该知道「正在获取音源」而不是对着
       *   一个不动的播放条猜。换源之后这一句变成「播放失败，正在切换第 N 个音源」。
       */
      status: loadingText(song, attempt),
      buffering: true,
      context: ctx,
      // 位置先摆到要起播的那一处：底栏在「正在获取音源」那一两秒里也不该显示上一首的进度
      currentTime: startAt,
      /*
       * 歌词与音轨只在首次尝试时清空：换源时把它们清掉，界面会先白一下再重新填回来
       * （歌词有缓存、音轨要再探一次），而这两样与「用哪个音源拉同一份音频」无关。
       */
      ...(attempt === 0
        ? { lyrics: EMPTY_LYRIC, lyricsLoading: true, tracks: [], activeTrack: -1 }
        : {})
    })
    // 在途的那一次加载（HLS 要先动态 import）从这一刻起作废
    const token = ++loadToken
    await applySource(song, url, hlsSong && !radioTranscode, relayHls)
    // await 期间用户切了歌 / 清了队列：这一趟不该再往 audio 上挂任何东西
    if (token !== loadToken) return
    loadedSongId = song.id
    /*
     * 用 **store 里那一份**音量，不是设置里那份：取消投送时 `restoreLocalOutput` 把本机
     * 音量写回 store 并立刻落盘，但落盘是异步的 —— 用户取消后马上点播放，读设置会读到
     * 上一个值，于是「滑条是一个数、声音是另一个数」。store 才是此刻的真值
     * （启动时由 primeAudio 从设置里灌进来）。
     */
    audio.volume = get().volume
    /*
     * 「从第几秒开始」：此刻元数据还没到，但规范允许先设 currentTime —— 浏览器会把它记成
     * 「起播位置」，等 metadata 到位再生效（Chromium 就是按这个实现的），不会抛错。
     */
    if (startAt > 0) audio.currentTime = startAt

    if (!autoplay) {
      /*
       * 暂停着载入：不调 play()，也**不上超时表** —— 那张表的意思是「预算内没出声就算这个
       * 音源不行」，而这里本来就不该出声（上了表会白扣一次尝试次数，还会自己换源）。
       * 收尾那一套（记账 / 歌词 / 音轨）照做：用户看到的是「暂停在原位」，该有的信息都在。
       */
      clearSourceTimer()
      set({ buffering: false, status: null, playing: false })
      finishStart(song, ctx)
      return
    }

    // 预算内还没出声就算这个音源不行（见 playback-policy 的 sourceTimeoutFor）
    armSourceTimer(song, attempt)

    try {
      await audio.play()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const rejection = classifyPlayRejection(message)
      /*
       * NotAllowedError 只会在「没有用户手势」时出现，属于程序问题而非资源问题 ——
       * 这一条**不换源**（换个地址照样会被拦），也不该把它算进尝试次数里。
       */
      if (rejection === 'not-allowed') {
        clearSourceTimer()
        set({
          buffering: false,
          playing: false,
          status: null,
          error: '浏览器阻止了自动播放，请点一下播放按钮'
        })
        return
      }
      /*
       * AbortError = 这次 play() 被**更新的加载**打断了（用户切歌 / 重试换了地址 / 用户按了暂停），
       * 属于正常的加载取消，不是「这个源不行」。算成失败会让新歌一开播就顶着上一首的
       * 「无法播放」，还白扣一次尝试次数。
       * 此时状态归新的那一次加载所有（它自己会设 buffering）—— 只有在「用户按了暂停」
       * 这一种情况下才需要我们把加载态收掉，否则会一直转圈。
       */
      if (rejection === 'aborted') {
        // 用户自己按的暂停：加载态与那句提示都该跟着收掉（新的加载会自己重新上表）
        if (audio.paused) {
          clearSourceTimer()
          set({ buffering: false, status: null })
        }
        return
      }
      // 其余 play() 失败与 error 事件同路：都可能是「这个源不行」，交给同一套判定
      handlePlaybackFailure(song, '资源加载失败')
      return
    }

    /*
     * ★ `await play()` 也是一次「让出」：这期间用户完全可能切歌 / 换源 / 清队列。
     *   浏览器在 src 被换掉时通常会以 AbortError 拒绝这个 promise（上面那条分支就接住了），
     *   但「resolved」并不能证明**此刻放的还是这一首** —— 少了这道闸，旧的那一次成功会照样
     *   往下走 finishStart：往服务端多报一次播放、还可能把旧的音轨 / 歌词收尾写进新歌。
     */
    if (token !== loadToken) return

    // 这一首真的响了：记账 + 封面主色 + 歌词 + 音轨（见 finishStart）
    finishStart(song, ctx)
  }

  /**
   * 一首歌「已经就位」之后的收尾：记账、封面主色、歌词、音轨探测。
   *
   * ★ 为什么从 startSong 里拆出来：有两种「就位」——真的响了（`audio.play()` 成功），
   *   以及**暂停着载入**（取消投送时接着上一路，见 resumeLocal）。后者不调 play()，
   *   但歌词与音轨一样要有，否则用户切回本机看到的是「暂停 + 空歌词」，像是丢了东西。
   */
  function finishStart(song: Song, ctx: PlaybackContext | null): void {
    const settings = useSettings.getState().settings
    markPlayed(song, ctx)
    const client = useAuth.getState().client

    // 封面主色 → 整页主题色（本地文件没有封面可取，只有从曲库那边凑得出地址时才去取）
    if (settings.accentFromCover) {
      const coverAbsolute = buildCoverUrl(songCoverUrl(song), resourceContext(), 96)
      if (coverAbsolute) {
        void fetchCoverAccentFor(coverAbsolute).then((hex) => {
          if (hex && get().currentSong()?.id === song.id) useSettings.getState().setCoverAccent(hex)
        })
      }
    }

    void loadLyrics(song).then(({ parsed, failed }) => {
      if (get().currentSong()?.id !== song.id) return
      set({ lyrics: parsed, lyricsLoading: false, lyricFailed: failed })
    })

    // 原伴唱多音轨探测（失败静默：绝大多数歌都是单轨；本地文件与未登录时不探）
    if (client && song.id > 0) {
      void client
        .request<{ tracks: { index: number; title: string | null; language: string | null }[] }>(
          `/songs/${song.id}/audio-tracks`
        )
        .then((res) => {
          if (get().currentSong()?.id !== song.id) return
          const tracks = res.tracks ?? []
          /*
           * 「此刻在放哪一条轨」：用户点过切轨就以他选的为准（重试路径上尤其重要 ——
           * 否则界面会跳回原唱，而声音还在伴奏上）。没点过才取第一条可用轨。
           */
          const preferred =
            requestedTrack != null && tracks.some((t) => t.index === requestedTrack)
              ? requestedTrack
              : tracks.length > 1
                ? tracks[0].index
                : -1
          set({
            tracks: tracks.map((t) => ({ index: t.index, title: t.title, language: t.language })),
            activeTrack: preferred
          })
        })
        .catch(() => set({ tracks: [], activeTrack: -1 }))
    }
  }

  /**
   * 起播成功后，把**队列里的下一首**交给后端预热（`?prefetch=1`）。
   *
   * ★ 只预热一首、而且要按顺序来：随机播放的「下一首」由 order 决定，不能拿 queue 的下标猜。
   * ★ 单曲循环不预热：下一首就是正在放的这一首，已经在缓存/播放中了。
   * ★ 本地文件不预热（`prefetchSongPath` 会返回 null）：它们不经过网络，预热没有意义。
   */
  function prefetchUpcoming(): void {
    const client = useAuth.getState().client
    if (!client) return
    const { queue, order, cursor, playMode } = get()
    if (playMode === 'single' || cursor < 0 || order.length <= 1) return
    const nextCursor = cursor + 1 >= order.length ? 0 : cursor + 1
    const next = queue[order[nextCursor]]
    if (!next) return
    const { settings } = useSettings.getState()
    schedulePrefetch(
      client,
      prefetchSongPath(next, {
        quality: settings.quality,
        normalize: settings.volumeNormalize
      })
    )
  }

  /**
   * 播放失败时的统一处置：**换下一个音源**；切满仍不出声就跳到下一首。
   *
   * ★ 提示一律落在**播放控制栏的歌手位置**（PlayerBar 读 `status` / `error`），**不发 toast**：
   *   音源成片失效时 toast 会一屏一屏地堆（一首歌就好几条），把用户真正要看的那句话挤没。
   * ★ 换源是**重新向后端要一次地址**而不是「同一个地址再拉一遍」：找别的音源只有后端做得到
   *   （它才有插件、才有跨插件搜索），`retry` 参数保证这次请求不被浏览器缓存吃掉。
   * ★ 切满之前**不判死**：底栏说的是「正在切换第 N 个音源」，不是「无法播放」。一次瞬时失败
   *   （直链过期 / 后端正在换源 / IO 抖动）很常见，切一两次往往就回来了。
   * ★ 换源**不在这一下立刻发生**（见 playback-policy 的 SOURCE_SWITCH_BACKOFF_MS）：等一段递增的时间再要新
   *   地址 —— 一来给后端后台换源留出落地的时间（它才是真正会换源的那一方），二来保证同一
   *   时刻只有一次尝试在飞（以前是每 3s 再叠一层，四次尝试等于四个并行解析）。
   *   `pendingSwitch` 同时是「已经安排过了」的闸，迟到的错误不会再叠一次。
   */
  function handlePlaybackFailure(song: Song, detail: string): void {
    /*
     * ★ 只认「此刻正在放的那一首」：切歌 / 换源之后，上一次加载的失败会迟到 —— `play()` 的
     *   promise 被新一次加载打断时尤其常见。放它进来就会在**新歌刚起播的瞬间**把「无法播放」
     *   写到播放条上（新歌其实一点问题都没有），还白扣一次尝试次数。
     */
    if (get().currentSong()?.id !== song.id) return
    // 同一轮里已经安排过换源：error 事件与 play() 拒绝常常成对到达，只认第一下
    if (pendingSwitch?.songId === song.id) return
    clearSourceTimer()

    // 「换源 / 判死 / 终止」的判定在 playback-policy（纯函数、有单测），这里只执行
    const decision = decideAfterFailure(song, currentAttempt, consecutiveFailures)
    consecutiveFailures = decision.consecutiveFailures

    if (decision.action === 'switch') {
      /*
       * 状态先摆出来：退避期间底栏要如实显示「正在换源」，而不是停在那儿一动不动。
       * 文案与 startSong 里那一句一致（loadingText 是唯一口径）。
       */
      const nextAttempt = decision.nextAttempt
      set({ status: loadingText(song, nextAttempt), buffering: true, error: null })
      pendingSwitch = {
        songId: song.id,
        attempt: nextAttempt,
        timer: window.setTimeout(
          () => {
            pendingSwitch = null
            // 退避期间用户可能已经切歌 / 暂停：那就不该再替他把这首放起来
            if (get().currentSong()?.id !== song.id) return
            // 退避期间它自己出声了（超时那一路尤其可能）：那就别再打断它
            if (get().playing) return
            void startSong(song, get().context, nextAttempt)
          },
          sourceSwitchBackoffFor(song, nextAttempt)
        )
      }
      /*
       * ★ 不在这里主动掐断 audio（`removeAttribute('src') + load()`）：那会在退避期间再触发一次
       *   pause / durationchange，把刚摆上去的「正在切换音源」和进度一起刷掉，而且可能误伤
       *   「慢一拍才出声」的那一次加载。旧请求会在下一次 startSong 换 src 时由浏览器中止 ——
       *   那时它本来也已经没用了。
       */
      return
    }

    set({ buffering: false, playing: false, status: null, error: `无法播放：${detail}` })

    /*
     * stop：连续几首都切满仍不出声 —— 这不是「某首歌的源坏了」，而是整条路都断了（后端不可达 /
     * 音源配置全失效）。继续自动往下跳只会一首首地试、把用户晾在跳动的界面上。停下来，
     * 把结论留在底栏上（红字），由用户决定什么时候再试。
     */
    if (decision.action === 'stop') {
      set({ error: `连续 ${MAX_CONSECUTIVE_FAILURES} 首歌曲无法播放，终止播放` })
      return
    }

    // give-up：队列里只有这一首就没有「下一首」可跳，把上面那句留在底栏
    if (get().order.length <= 1) return
    // force：单曲循环下也要真的换一首，否则坏源会在原地无限重放（见 step 的说明）
    void step(1, true, true)
  }

  /**
   * 按 order 前进/后退，返回是否成功移动游标。
   *
   * `force` 只给「这首歌放不出来」那条路用：单曲循环下（single + auto）它必须**真的换一首**，
   * 而 step 平时在那种模式下的语义是「把当前这首从头再放一遍」—— 对一首放不出来的歌，
   * 那等于原地打转。
   */
  async function step(direction: 1 | -1, auto: boolean, force = false): Promise<void> {
    const { order, cursor, queue, playMode } = get()
    if (order.length === 0) return

    // 用户自己点的上一首/下一首：这一下不算「自动跳」，连续失败的计数重新开始
    if (!auto) consecutiveFailures = 0

    if (playMode === 'single' && auto && !force) {
      audio.currentTime = 0
      await audio.play().catch(() => undefined)
      return
    }

    let nextCursor = cursor + direction
    /* 放完队尾接回队首：三档模式都接着放（曾经还有一档「顺序播放」是播完就停，那一档已去掉） */
    if (nextCursor >= order.length) nextCursor = 0
    if (nextCursor < 0) nextCursor = order.length - 1

    set({ cursor: nextCursor })
    const song = queue[order[nextCursor]]
    if (song) await startSong(song, get().context)
  }

  /* ── audio 事件接线（只接一次）── */
  audio.addEventListener('timeupdate', () => {
    set({ currentTime: audio.currentTime })
    updatePositionState()
    // 播放进度按 5 秒一跳落盘（见 PROGRESS_PERSIST_INTERVAL_MS 的说明）
    schedulePositionPersist()
  })
  audio.addEventListener('durationchange', () => {
    const song = get().currentSong()
    // 直播按 0 处理：HLS 走 MSE 时 Chromium 报的是一个随缓冲增长的有限值（见 isLiveNow）
    const live = song?.type === 'radio' || song?.is_live === true
    set({ duration: !live && Number.isFinite(audio.duration) ? audio.duration : 0 })
  })
  /*
   * 真出声了：撤掉起播超时的表，并把「正在获取音源 / 切换音源」那几句一次收掉。`error` 在
   * 这里兜的是迟到的那一笔 —— 错误事件比成功晚到一帧时，一首正在正常播放的歌会一直挂着红字。
   * ★ 还要撤掉**已安排但还没到点**的换源：退避期间它自己出声了（慢一拍的那一次加载），
   *   再按计划换一次就等于把刚响起来的歌打断。
   */
  audio.addEventListener('playing', () => {
    clearSourceTimer()
    cancelPendingSwitch()
    set({ playing: true, buffering: false, error: null, status: null })
  })
  audio.addEventListener('pause', () => {
    /*
     * 一并收掉加载态与那句提示：暂停之后没有「正在等数据」这回事。留着的话，界面会一边显示
     * 暂停、一边还在转圈并说「正在获取音源…」（state/useNowPlayingStatus 就是按它们判的）。
     * 重新播放时 play() / waiting 会把它再置起来。
     * ★ 例外：正在等换源（pendingSwitch）时，这个 pause 往往是**加载失败自己停下来的**副产物，
     *   不是用户按的。那一句「正在切换第 N 个音源…」要留着，加载态也要留着。
     *   「用户真的按了暂停」走的是 pause()/toggle() 两个动作，它们在那里显式取消换源。
     */
    clearSourceTimer()
    set(
      pendingSwitch || switchingSource
        ? { playing: false }
        : { playing: false, buffering: false, status: null }
    )
    // 通过暂停操作（而非自动播放）也要同步到托盘与系统媒体控件
    const song = get().currentSong()
    if (song) {
      updateMediaSession(song, false)
      void window.songloft.tray.update({
        title: song.title,
        artist: song.artist,
        playing: false,
        favorite: false
      })
    }
    /*
     * 暂停是「听到哪儿」定下来的时刻：立刻写一次，不等 5 秒那一跳。
     * 切歌时这个事件也会响一次，但那时 currentTime 已经归零、当前曲也换人了 ——
     * buildPositionPatch 只会返回 null，不会把上一首的位置记到新歌头上。
     */
    void persistPositionNow()
  })
  /*
   * 「等数据」有两种，说法也不一样：
   *   · 还没开声（currentTime === 0）—— 那是在找音源 / 打开文件，那句提示由 startSong 摆着，
   *     这里不要覆盖它；
   *   · 播到一半没数据了 —— 这才是缓冲，单独说一句（用户能分辨「换源」和「网络慢」）。
   */
  audio.addEventListener('waiting', () => {
    set(audio.currentTime > 0 ? { buffering: true, status: '缓冲中…' } : { buffering: true })
  })
  audio.addEventListener('canplay', () => set({ buffering: false }))
  audio.addEventListener('ended', () => {
    /*
     * 「自动播放下一首」关掉时，一首放完就停在末尾：不跳下一首、也不报错。
     * 状态在这里显式收一遍 —— `pause` 事件通常先到，但那是浏览器行为，不该当成契约
     * （测试环境 / 个别平台补事件的方式不一样）。
     */
    if (useSettings.getState().settings.uiSettings?.autoNext === false) {
      set({ playing: false, buffering: false, status: null })
      void persistPositionNow()
      return
    }
    void step(1, true)
  })
  audio.addEventListener('error', () => {
    /*
     * 这笔错误要不要算到当前这一首头上 —— 判据（迟到地址 / code 1 / HLS 通道）在
     * playback-policy 的 isCurrentSourceError 里，带单测；这里只把三个事实喂进去。
     */
    if (
      !isCurrentSourceError({
        code: audio.error?.code,
        expectedSrc,
        actualSrc: audio.src,
        hlsActive: hlsChannel.isActive()
      })
    )
      return

    const song = get().currentSong()
    if (!song) return
    handlePlaybackFailure(song, describeMediaError(audio.error?.code))
  })

  return {
    queue: [],
    order: [],
    cursor: -1,
    playing: false,
    buffering: false,
    currentTime: 0,
    duration: 0,
    volume: useSettings.getState().settings.volume,
    muted: false,
    playMode: useSettings.getState().settings.playMode,
    error: null,
    status: null,
    lyrics: EMPTY_LYRIC,
    lyricsLoading: false,
    lyricFailed: false,
    tracks: [],
    activeTrack: -1,
    context: null,

    currentSong: () => {
      const { queue, order, cursor } = get()
      if (cursor < 0 || cursor >= order.length) return null
      const song = queue[order[cursor]]
      return song ? songInfoOf(song) : null
    },

    playSongs: async (songs, startIndex = 0, context = null) => {
      queueRestoreGeneration += 1
      if (songs.length === 0) return
      // 用户挑的歌单/歌曲：这是一轮新的播放，接着上一轮「全放不出来」的账不该算到它头上
      consecutiveFailures = 0
      const mode = get().playMode
      const order = orderForMode(mode, songs.length, startIndex)
      const cursor = order.indexOf(startIndex)
      set({ queue: songs, order, cursor: cursor >= 0 ? cursor : 0, context })
      await startSong(songs[startIndex], context)
    },

    playSong: async (song, context = null) => {
      await get().playSongs([song], 0, context)
    },

    toggle: async () => {
      if (get().cursor < 0) {
        // 队列空：让调用方决定放什么，这里只提示
        return
      }
      /*
       * 投送中：本机的 audio 一直是暂停的（投送根本不给它 src），所以这里不能看 audio.paused，
       * 要看**设备**在不在放 —— 那件事由轮询写进 `playing`。暂停/继续都发给音箱。
       */
      if (castBridge) {
        if (get().playing) {
          castBridge.pause()
          set({ playing: false })
        } else {
          castBridge.play()
          set({ playing: true })
        }
        return
      }
      /*
       * 正在等换源：这一下「播放」交给那次换源，不要另起一次加载 —— 此刻 audio 上还挂着
       * 上一次失败的加载，play() 只会再报一次错，把「正在切换」的提示换成红字。
       */
      if (pendingSwitch) return
      if (!audio.paused) {
        cancelPendingSwitch()
        audio.pause()
        return
      }
      /*
       * 本机还没载入这一首（刚取消投送、或者投送期间又切过歌）：先加载再放。
       * 不这么写的话，audio 上挂的还是投送之前那一首，一点播放就响错歌。
       */
      const notLoaded = get().currentSong()
      if (notLoaded && loadedSongId !== notLoaded.id) {
        consecutiveFailures = 0
        /*
         * 恢复会话时预载的那一轨：把上次听到的位置交给 startSong —— 否则这次重新加载
         * 会从 0 开始，restoreQueue 里设好的 currentTime 当场丢掉。
         */
        const resumeAt =
          pendingRestorePosition?.songId === notLoaded.id ? pendingRestorePosition.seconds : 0
        pendingRestorePosition = null
        await startSong(notLoaded, get().context, 0, resumeAt > 0 ? { startAt: resumeAt } : {})
        return
      }
      /*
       * 上一轮已经放不出来（底栏还挂着那句结论）时，这一下「播放」应当被理解成**再试一次这首歌**
       * —— 重新向后端要地址（重新解析 / 重新找源），而不是拿同一个旧地址再拉一遍。
       * 计数归零，于是它又享有完整的一轮换源；用户手点一下也算「不是自动跳」。
       */
      const song = get().currentSong()
      if (get().error && song) {
        consecutiveFailures = 0
        await startSong(song, get().context, 0)
        return
      }
      await audio.play().catch((error: unknown) => {
        set({ error: error instanceof Error ? error.message : '播放失败' })
      })
    },

    // 用户按下暂停 = 此刻不要自动放歌：退避中的那次换源一并作废（见 pause 事件的说明）
    pause: () => {
      if (castBridge) {
        castBridge.pause()
        set({ playing: false })
        return
      }
      cancelPendingSwitch()
      audio.pause()
    },

    /*
     * 「取消投送 → 声音回到本机」的那一步：把当前这一首在本机载到设备刚才的位置。
     *
     * ★ 不动 queue / order / cursor / playMode：这是**同一次收听换了个出口**，
     *   不是一次新的播放 —— 动了队列，用户按「下一首」就会跳到别处去。
     * ★ 连续失败的账清零：上一次失败是投送那边的事，不该让它一回来就判死这一首。
     */
    resumeLocal: async (position, autoplay) => {
      const song = get().currentSong()
      if (!song) return
      consecutiveFailures = 0
      // account: false —— 这一首在投送开始时已经记过一次，别在历史里再添一条
      await startSong(song, get().context, 0, { startAt: position, autoplay, account: false })
    },

    next: async (auto = false) => step(1, auto),

    previous: async () => {
      /*
       * 播过 5 秒以上先回到开头，这是播放器的通用约定。
       * ★ HLS 直播没有「开头」：它的时间轴只有一小段直播窗口，seek 到 0 会落到窗口外，
       *   hls.js 只能报错或傻等。这种情形直接按「上一首」处理。
       */
      if (get().currentTime > 5 && !hlsChannel.isActive()) {
        if (castBridge) {
          castBridge.seek(0)
          set({ currentTime: 0 })
          return
        }
        audio.currentTime = 0
        return
      }
      await step(-1, false)
    },

    seek: (seconds) => {
      if (castBridge) {
        // 投送时进度由设备那边走：设备不知道「我们在拖」，直接把绝对秒数发过去
        const total = get().duration
        const target = Math.max(0, total > 0 ? Math.min(seconds, total) : seconds)
        castBridge.seek(target)
        set({ currentTime: target })
        return
      }
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return
      audio.currentTime = Math.max(0, Math.min(seconds, audio.duration))
      set({ currentTime: audio.currentTime })
      updatePositionState()
      // 拖动进度是明确的用户意图：立刻落盘，别等到下一次 5 秒跳
      void persistPositionNow()
    },

    seekBy: (delta) => get().seek(get().currentTime + delta),

    reloadLyrics: async () => {
      const song = get().currentSong()
      if (!song) return
      // 「重试」的语义是「现在再去后端问一次」，所以要先丢掉这一首的缓存键 ——
      // 否则后端刚补齐歌词也拿不到（失败态下缓存里虽然没有，但重试前成功过一次的情况需要它）
      lyricCache.delete(lyricCacheKey(song))
      set({ lyricsLoading: true, lyricFailed: false })
      const { parsed, failed } = await loadLyrics(song)
      // 期间用户可能已经切歌，回来的结果不能再往界面上贴
      if (get().currentSong()?.id !== song.id) return
      set({ lyrics: parsed, lyricsLoading: false, lyricFailed: failed })
    },

    refreshCurrentSong: async () => {
      const song = get().currentSong()
      // 本地文件（id 为负）不在曲库里，没有「再取一次」这回事
      if (!song || song.id <= 0) return
      const client = useAuth.getState().client
      if (!client) return
      try {
        const fresh = await getSong(client, song.id)
        /*
         * 只换队列里那一个对象，别的一律不动：
         *   · 不碰 audio —— 变的是元数据（标题/封面/时长），正在播的那一轨不该被打断；
         *   · 不动 order / cursor —— 队列顺序与位置是用户的东西，跟元数据没关系。
         * 换法是 mergeMetadata（只补缺、不覆盖）：队列里那份副本可能带着客户端补齐的
         * 封面（iTunes 那条路，服务器不知道），整份换成 fresh 会把它擦回空。
         * 拉不到就维持原样（多半是这首歌刚被删掉）：播放器自己会走「播不了」那条路，
         * 这里不替它做决定。
         */
        const merged = mergeMetadata(song, fresh)
        useSongInfo.getState().put(merged)
        if (merged !== song) {
          set((state) => ({
            queue: state.queue.map((item) => (item.id === merged.id ? merged : item))
          }))
        }
      } catch {
        // 静默：这是后台同步，失败不值得打断用户
      }
    },

    setVolume: (volume) => {
      const clamped = Math.max(0, Math.min(1, volume))
      audio.volume = clamped
      audio.muted = false
      set({ volume: clamped, muted: false })
      /*
       * ★ 投送时落盘的是**设备音量**，不能当成用户的本机偏好存下来：取消投送之后
       *   用户会发现自己的音量被音箱那个值顶掉了（取消时会还原，见 state/dlna）。
       *   所以投送期间不落盘，本地偏好留到投送结束再写。
       */
      if (!castBridge) scheduleVolumePersist(clamped)
      /*
       * 投送时这一根滑条控的是**音箱的音量**：本机正静着，拖它却没反应会让人以为坏了。
       * 满窗播放、迷你条、托盘、媒体键、键盘音量键也都会走到这里 —— 这是唯一的口子，
       * 所以它们不必各自判断「现在是不是在投送」。
       */
      castBridge?.volume?.(Math.round(clamped * 100))
    },

    flushVolume: () => scheduleVolumePersist(get().volume, true),

    toggleMute: () => {
      const muted = !get().muted
      audio.muted = muted
      set({ muted })
    },

    cyclePlayMode: () => {
      /* 三档一圈：列表循环 → 单曲循环 → 随机 → 回到列表循环（曾经第一档是「顺序播放」，已去掉） */
      const modes: PlayMode[] = ['loop', 'single', 'random']
      const current = get().playMode
      get().setPlayMode(modes[(modes.indexOf(current) + 1) % modes.length])
    },

    /*
     * ★ 切换播放模式必须走这里，**不许只改设置**：`order` 与 `playMode` 是同一条语义的两半
     *   —— 只把 `playMode` 改成 random 而 `order` 还是 identity，`step()` 照样按队列顺序走
     *   （表现是「界面上是随机，下一首却按顺序」）。设置页那个下拉框曾经就是直接 patch
     *   设置的，缺陷正是这么来的；它现在也调用这个动作。
     */
    setPlayMode: (mode) => {
      queueRestoreGeneration += 1
      const { queue, cursor, order } = get()
      const currentIndex = cursor >= 0 && cursor < order.length ? order[cursor] : -1
      const nextOrder = orderForMode(mode, queue.length, currentIndex)
      const nextCursor = currentIndex >= 0 ? nextOrder.indexOf(currentIndex) : -1
      set({ playMode: mode, order: nextOrder, cursor: nextCursor })
      void useSettings.getState().patch({ playMode: mode })
    },

    addToQueue: (songs, position = 'end') => {
      queueRestoreGeneration += 1
      // 三件套（queue / order / cursor）的账目在 queue-ops 里统一算，这里只落状态
      const next =
        position === 'next' ? insertNextToQueue(get(), songs) : appendToQueue(get(), songs)
      set({ queue: next.queue, order: next.order, cursor: next.cursor })
    },

    /*
     * 从队列里删歌。删掉**正在放的那一首**时要立刻处置，否则会出现「界面没有当前曲、
     * 声音还在放」——以前那条路就是把游标置成 -1 就收工了。
     *
     * 现在的语义是最小惊讶的那一种：
     *   · 队列空了 → 彻底停下（摘源、清定时器、复位记账）；
     *   · 还有歌 → 游标停在接替它的那一首上：本来在放就接着放，本来是暂停就只把它摆好
     *     （`autoplay: false`，不替用户按播放键）。
     */
    removeFromQueue: (indexes) => {
      queueRestoreGeneration += 1
      const before = get()
      const next = removeQueueIndexes(before, indexes)
      if (!next.removedCurrent) {
        // 队列被删空（哪怕删的不是当前曲）：上下文跟着队列一起作废，否则歌单详情按钮
        // 会以为「这个歌单还在播」
        set({
          queue: next.queue,
          order: next.order,
          cursor: next.cursor,
          context: next.queue.length === 0 ? null : before.context
        })
        return
      }

      const wasPlaying = before.playing
      cancelPendingSwitch()
      clearSourceTimer()
      resetPrefetch()

      const song = next.cursor >= 0 ? (next.queue[next.order[next.cursor]] ?? null) : null
      set({
        queue: next.queue,
        order: next.order,
        cursor: next.cursor,
        context: song ? before.context : null,
        playing: false,
        buffering: false,
        status: null,
        error: null,
        currentTime: 0,
        duration: song?.duration ?? 0,
        lyrics: EMPTY_LYRIC,
        tracks: [],
        activeTrack: -1
      })

      // 状态先落，再停旧的那一路：pause 事件里的托盘 / 媒体控件读的是 store，早了会拿到被删的那首
      audio.pause()

      if (!song) {
        // 队列空了：没有什么可放，把本机这一路彻底卸掉（与 clearQueue 的收尾同口径）
        loadToken += 1
        hlsChannel.stop()
        expectedSrc = ''
        loadedSongId = -1
        audio.removeAttribute('src')
        currentAttempt = 0
        requestedTrack = undefined
        accountedSong = Number.NaN
        return
      }

      void startSong(song, before.context, 0, { autoplay: wasPlaying })
    },

    moveInQueue: (from, to) => {
      queueRestoreGeneration += 1
      const { queue, order, cursor, playMode } = get()
      if (from === to || from < 0 || to < 0 || from >= queue.length || to >= queue.length) return
      const currentIndex = cursor >= 0 && cursor < order.length ? order[cursor] : -1
      const nextQueue = [...queue]
      const [moved] = nextQueue.splice(from, 1)
      nextQueue.splice(to, 0, moved)
      /*
       * 队列重排后按**当前模式**重建顺序：非随机就是新队列的顺序，随机则重新洗牌。
       * ★ 这里曾经一律写成 identity —— 拖着队列整理一次，随机模式就当场退化成「按队列顺序
       *   一首一首来」，而图标还挂着随机。当前曲跟着它被拖到的新位置走，游标因此不跳。
       */
      const movedIndex = currentIndex < 0 || from !== currentIndex ? currentIndex : to
      const nextOrder = orderForMode(playMode, nextQueue.length, movedIndex)
      const nextCursor = movedIndex >= 0 ? nextOrder.indexOf(movedIndex) : -1
      set({ queue: nextQueue, order: nextOrder, cursor: nextCursor })
    },

    clearQueue: () => {
      queueRestoreGeneration += 1
      // 队列没了就没有「下一首」可预热，退避中的换源也不该再发生
      cancelPendingSwitch()
      resetPrefetch()
      // 在途的那一次加载作废；HLS 通道也要摘掉 —— 它的 destroy 才会停止拉切片
      loadToken += 1
      hlsChannel.stop()
      audio.pause()
      audio.removeAttribute('src')
      clearSourceTimer()
      // 队列清空后没有「期望地址」了：留着旧值会让下一首的 error 被误判成迟到的旧错误
      expectedSrc = ''
      currentAttempt = 0
      requestedTrack = undefined
      accountedSong = Number.NaN
      consecutiveFailures = 0
      set({
        queue: [],
        order: [],
        cursor: -1,
        context: null,
        playing: false,
        buffering: false,
        currentTime: 0,
        duration: 0,
        lyrics: EMPTY_LYRIC,
        error: null,
        status: null
      })
    },

    jumpTo: async (index) => {
      const { queue, order, context } = get()
      const cursor = order.indexOf(index)
      if (cursor < 0) return
      // 用户自己点的：撤掉上一首的定时器与待发生的换源，连续失败的账也不带过去
      clearSourceTimer()
      cancelPendingSwitch()
      consecutiveFailures = 0
      set({ cursor })
      const song = queue[index]
      if (song) await startSong(song, context)
    },

    setActiveTrack: async (track) => {
      const song = get().currentSong()
      if (!song) return
      set({ activeTrack: track })
      // 记下这份意图：这一轨若加载失败，换源要停在同一条轨上（见 requestedTrack）
      requestedTrack = track
      const settings = useSettings.getState().settings
      const url = buildSongUrl(song, resourceContext(), {
        quality: settings.quality,
        normalize: settings.volumeNormalize,
        track
      })
      const wasPlaying = !audio.paused
      // 切轨要打断的可能正是「退避中的换源」：那条路安排的重试属于上一轨，作废
      cancelPendingSwitch()
      // 换源走统一入口：它会先把 HLS 通道摘掉，再设 src 与新的「期望地址」
      // （多轨只存在于本地/网络歌曲，电台没有音轨 —— 所以这里一律按普通 src 挂）
      const token = ++loadToken
      await applySource(song, url, false)
      // 挂载期间用户已经切歌：这一轨不该再把 audio / 定时器往新歌头上套
      if (token !== loadToken) return
      // 切轨是一次新的尝试：计数归零，让这一轨也享有一整条候选链；起播超时表同样要重新上
      currentAttempt = 0
      armSourceTimer(song, 0)
      if (wasPlaying) await audio.play().catch(() => undefined)
    },

    restoreQueue: (songs, index, context, position = null) => {
      queueRestoreGeneration += 1
      if (songs.length === 0) return
      const settings = useSettings.getState().settings
      /*
       * ★ 游标无效（-1 / 越界）时**不能**拉成 0：那等于凭空选中第一首，用户重启后看到的
       *   「正在播放」是一件他从未播过的事。队列照摆、游标留空是唯一诚实的做法
       *   （落盘侧写 -1 的两种情形都是「没有当前曲」：整队只剩本机文件、游标本就无效）。
       */
      const hasCurrent = index >= 0 && index < songs.length
      /*
       * 顺序按**当前播放模式**重建（`primeAudio()` 已在 App 启动编排里先跑过，这里的
       * playMode 就是设置里那一档）：随机模式下写成 identity，重启后就会「图标是随机、
       * 下一首却按队列顺序」—— 那是同一个缺陷的另一条入口。
       */
      const order = orderForMode(get().playMode, songs.length, hasCurrent ? index : 0)
      // 恢复会话不是一次「上一轮全放不出来」的延续：连续失败的账从零开始
      consecutiveFailures = 0
      set({
        queue: songs,
        order,
        cursor: hasCurrent ? order.indexOf(index) : -1,
        // ★ 上下文也要一并还原：它标着「这个队列是从哪儿播起来的」，
        //   Panel 的「来自歌单/歌手」徽标、以及后续 /songs/{id}/played 的上报都读它。
        //   只恢复 queue/index 而丢掉这一项，等于每次重启都忘了来源。
        context,
        // 不自动播放：恢复会话时突然出声是很糟的体验
        playing: false,
        currentTime: 0,
        duration: 0,
        // 上一轮留下的红字 / 加载态 / 歌词都不属于这份新队列
        error: null,
        status: null,
        buffering: false,
        lyrics: EMPTY_LYRIC,
        lyricsLoading: false,
        lyricFailed: false,
        tracks: [],
        activeTrack: -1
      })
      if (!hasCurrent) return

      const song = songs[index]
      hlsChannel.stop()
      if (isHlsSong(song) || song.is_video) {
        /*
         * ★ HLS 电台与视频歌曲**都不预载**：
         *   · HLS 一挂上就会去拉清单与切片（直播没有「缓冲够了就停」这一说）；
         *   · 视频那条 `preload=auto` 会成片地往下拉，而这里只是「恢复上次队列、停在
         *     暂停态」—— 一次启动就替用户白下几百 MB 视频，没有道理。
         * 地址留给用户点播放时再加载 —— `loadedSongId` 保持 -1，toggle 那边认得出来
         * 「本机还没载入这一首」。
         */
        expectedSrc = ''
      } else {
        const url = buildSongUrl(song, resourceContext(), {
          mediaVideo: song.is_video,
          quality: settings.quality,
          normalize: settings.volumeNormalize
        })
        // 拿不到地址（这首被删了 / 没有可播源）就只留队列：点播放时走正常的换源链
        expectedSrc = ''
        if (url) {
          audio.src = url
          // 与 startSong 同一套记账：这里也是「准备好一首但不播」，之后 play() 失败时要能按链换源
          expectedSrc = audio.src
        }
      }
      /*
       * 上次听到哪儿：只有「记忆播放进度」开着、记录对应的**正是这一首**时才采纳
       * （队列换过、歌被删过都会对不上）。HLS / 视频不预载，位置无处可落，这两类跳过。
       */
      const restored =
        position && remembersProgress() && position.songId === song.id && canRestorePosition(song)
          ? restoredPositionFor(position.seconds, song.duration)
          : 0
      if (restored > 0) {
        audio.currentTime = restored
        // 不等 metadata：底栏与歌词先按这个位置排好，用户看到的就是「停在上次那儿」
        set({ currentTime: restored })
        // 交接给 toggle：点播放时那条「还没载入」的分支要拿它当 startAt（见 pendingRestorePosition）
        pendingRestorePosition = { songId: song.id, seconds: restored }
      }
      currentAttempt = 0
      audio.volume = settings.volume
      updateMediaSession(song, false)
      /*
       * ★ 与其余几处一样要过「还是这一首吗」：歌词是异步取的，而这段恢复发生在启动
       *   编排里 —— 用户完全可能在它落地之前就双击了别的歌。少了这道守卫，回来的那份
       *   歌词会贴到新歌上（症状是「一开机就有歌词，但和正在放的这首对不上」）。
       */
      void loadLyrics(song).then(({ parsed, failed }) => {
        if (get().currentSong()?.id !== song.id) return
        set({ lyrics: parsed, lyricsLoading: false, lyricFailed: failed })
      })
    },

    restoreLastQueue: async () => {
      const { settings } = useSettings.getState()
      const wanted = settings.lastQueue
      if (wanted.length === 0) return
      const client = useAuth.getState().client
      // 队列里存的都是曲库 id，没有会话就取不回来（免登录时开机照常不恢复，不是错误）
      if (!client) return

      const wantedIndex = settings.lastQueueIndex
      const generation = ++queueRestoreGeneration
      const position = {
        songId: settings.lastPositionSongId,
        seconds: settings.lastPosition
      }
      let restored: RestoredQueueState<Song> | null = null
      let baseQueue: Song[] = []
      let baseOrder: number[] = []

      const isActive = (): boolean => {
        if (generation !== queueRestoreGeneration) return false
        if (!restored) return true
        // 切歌只改 cursor，queue/order 引用不变，仍可补齐；用户增删/重排/新一轮播放会换掉它们。
        return get().queue === baseQueue && get().order === baseOrder
      }

      try {
        await restoreQueueRequests<Song>({
          wanted,
          currentIndex: wantedIndex,
          fetchSong: (id) => client.request<Song>(`/songs/${id}`),
          // 后端 v2.13.16 起可以按 ID 批量取：一批合成一次请求，不再每首一个
          fetchSongs: (ids) => getSongsBatch(client, ids),
          isActive,
          onBatch: (fetched) => {
            if (!restored) {
              /*
               * 首批只包含当前曲附近的原始下标。当前索引必须按**过滤后的数组**重定位，
               * 否则前面有缺失歌曲时会落到另一首；游标 -1 则保持“只摆队列、不选中”。
               */
              const positions = [...fetched.keys()].sort((a, b) => a - b)
              const songs = positions.map((at) => fetched.get(at)!).filter(Boolean)
              if (songs.length === 0) return
              let currentIndex = -1
              if (wantedIndex >= 0) currentIndex = positions.indexOf(wantedIndex)
              get().restoreQueue(songs, currentIndex, settings.lastQueueContext, position)
              // restoreQueue 会推进 generation；这里是同一次恢复的内部初始化，不代表被用户取消。
              // 用独立 token 记录“结构快照”，后续 isActive 只比较队列/order 引用。
              queueRestoreGeneration = generation
              baseQueue = get().queue
              baseOrder = get().order
              restored = {
                queue: baseQueue,
                order: baseOrder,
                cursor: get().cursor,
                positions: positions.filter((at) => fetched.get(at))
              }
              return
            }

            const next = mergeRestoredQueue(restored, fetched, get().playMode)
            restored = next
            baseQueue = next.queue
            baseOrder = next.order
            set({ queue: next.queue, order: next.order, cursor: next.cursor })
          }
        })
      } catch {
        /* 队列恢复失败不该拦住启动；已恢复的部分继续可用 */
      }
    }
  }
})

/* ─────────────────────── 持久化播放状态（会话还原） ─────────────────────── */

/** 队列落盘的节流窗口：用户动作不在这里等，退出 / 暂停时另有 flushSessionState */
const QUEUE_PERSIST_DEBOUNCE_MS = 1500

let queueTimer: number | null = null

/**
 * 上一次「已排队要写」的三件套。
 *
 * ★ 为什么按**引用**比而不是比内容：`timeupdate` 每秒把 `currentTime` 改四次，每次都是一个
 *   新的 state 对象；而 queue / order / context 只在真的变化时被换成新引用（增删改都走
 *   「set 一份新数组」）。引用比较 O(1)、零分配，足以把「只是进度在走」的通知全挡掉 ——
 *   原先的写法是「1500ms 内不排新的」，于是定时器一到就被下一帧 timeupdate 重新排上，
 *   实际是持续 1.5s 写一次整份 config.json，而队列一个字都没变。
 */
let queuedQueueSignature: {
  queue: Song[]
  cursor: number
  context: PlaybackContext | null
} | null = null

/**
 * 在线队列那一份记录只属于**已登录的会话**。
 *
 * 「上次队列」是在线播放列表在客户端唯一的落点：登录时由 usePlayer.restoreLastQueue
 * 还原，之后由这里随时覆写。免登录（包括双击文件直接以迷你形态启动的那一趟）答不上
 * 「在线队列长什么样」，让它写进去的后果是把上一次登录留下的那份抹成空 ——
 * 表现是「听了几首本地文件，再登录回来，上次的播放队列没了」。
 */
function ownsOnlineQueue(): boolean {
  return useAuth.getState().status === 'authenticated'
}

function clearQueueTimer(): void {
  if (queueTimer === null) return
  window.clearTimeout(queueTimer)
  queueTimer = null
}

/**
 * 在线队列那一份：只记曲库里的歌；这一趟不该写时返回 null。
 *
 * ★ 本地文件（id 为负）重启之后是按**路径**重建的（另一份记录，见 buildLocalQueuePatch），
 *   混进 id 数组只会在下次开机时白跑一批注定失败的请求。
 * ★ 落盘的游标要按**留下来的那一份**重算：直接写 queue 里的下标，一旦前面有本地文件
 *   被筛掉，恢复出来的位置就整体前移了（表现是「开机后队列停在了别的歌上」）。
 */
function buildOnlineQueuePatch(): Pick<
  AppSettings,
  'lastQueue' | 'lastQueueIndex' | 'lastQueueContext'
> | null {
  if (!ownsOnlineQueue()) return null
  const { queue, order, cursor, context } = playerCore.getState()
  const persisted = queue.filter((song) => song.id > 0).slice(0, SESSION_QUEUE_LIMIT)
  /*
   * ★ 队列非空、却一首曲库的歌都没有 = 整队都是本机文件（负 id 只有这一种来源）。
   *   这一趟不该动落盘那一份：用户在已登录的窗口里双击一个音频文件，把「上次队列」
   *   清成空，等于用本地播放列表的**内容**改写了在线播放列表 —— 正是要避免的那件事。
   *   （队列真的空掉是另一回事：那是用户自己清空队列，照记不误。）
   */
  if (persisted.length === 0 && queue.length > 0) return null
  const current = cursor >= 0 && cursor < order.length ? queue[order[cursor]] : undefined
  return {
    lastQueue: persisted.map((song) => song.id),
    lastQueueIndex: current && current.id > 0 ? persisted.indexOf(current) : -1,
    lastQueueContext: context
  }
}

/**
 * 本机文件那一份：整队都是本机文件时才写（与在线那一份互斥，谁也不覆盖谁）。
 *
 * ★ 双击文件那一刻整队就换成本机文件了，哪怕当前是登录态 —— 这一份仍该记下来，
 *   否则「拿本机文件听了一晚上，第二天免登录启动时队列是空的」。
 * ★ 「清空队列」要不要清这一份，取决于会话：免登录时那是用户真的清空了它；登录态下
 *   清空的是在线播放列表，不该顺带把上一份本机记录抹掉。
 */
function buildLocalQueuePatch(): Pick<
  AppSettings,
  'lastLocalQueue' | 'lastLocalQueueIndex'
> | null {
  const { queue, order, cursor } = playerCore.getState()
  const allLocal = queue.length > 0 && queue.every((song) => song.id < 0 && !!song.file_path)
  if (!allLocal && !(queue.length === 0 && !ownsOnlineQueue())) return null
  const current = cursor >= 0 && cursor < order.length ? queue[order[cursor]] : undefined
  return {
    lastLocalQueue: queue.slice(0, SESSION_QUEUE_LIMIT).map((song) => song.file_path ?? ''),
    // order[cursor] 就是这一首在**队列**里的下标，正是 lastLocalQueue 要的口径
    lastLocalQueueIndex: current && current.id < 0 && current.file_path ? order[cursor] : -1
  }
}

/**
 * 会话队列的一次性补丁：在线 + 本机两份合成一次写（合并后退出时也只写一次盘）。
 * 两份各自的写入条件见上面两条注释；都不该写时返回 null。
 */
function buildQueuePatch(): Partial<AppSettings> | null {
  const patch: Partial<AppSettings> = {}
  const online = buildOnlineQueuePatch()
  if (online) Object.assign(patch, online)
  const local = buildLocalQueuePatch()
  if (local) Object.assign(patch, local)
  return Object.keys(patch).length > 0 ? patch : null
}

/* ─────────────────────── 持久化播放进度（只记当前这一首） ─────────────────────── */

/**
 * 进度落盘的节流窗口（ms）。
 *
 * ★ 相比 `timeupdate` 的 4 次/秒，这是 5 秒一跳：一次 patch 在主进程就是「现读整份
 *   config.json + 写回」，按帧写等于拿磁盘换一个没人看的数字。暂停 / 拖动进度 / 退出
 *   另有立即落盘（见 persistPositionNow 与 flushSessionState）。
 */
const PROGRESS_PERSIST_INTERVAL_MS = 5000
/** 恢复时的安全边距：离末尾不足这么多秒就当这首已经听完，从 0 开始 */
const PROGRESS_RESTART_MARGIN_S = 5

let positionTimer: number | null = null
/**
 * 预载了、但还没真正 startSong 的那一轨的位置。
 *
 * ★ 为什么需要它：restoreQueue 只把 `audio.src` 挂上（不走 startSong，所以 `loadedSongId`
 *   仍是 -1）。用户点播放时 toggle 走「本机还没载入这一首」那条分支 → startSong 从 0
 *   重新加载，restoreQueue 里刚设好的 currentTime 就白设了。
 */
let pendingRestorePosition: { songId: number; seconds: number } | null = null

/** 「记忆播放进度」开关（缺省开：老配置里没有这一项时按开处理） */
function remembersProgress(): boolean {
  return useSettings.getState().settings.uiSettings?.rememberProgress !== false
}

/**
 * 这一首的进度值不值得记 / 能不能恢复。
 *
 * ★ 直播没有「位置」这回事；HLS 与视频在恢复时**刻意不预载**（见 restoreQueue），
 *   位置无处可落 —— 记了也只会在下次开机时被丢掉。
 */
function canRestorePosition(song: Song): boolean {
  return !song.is_live && song.type !== 'radio' && !song.is_video && !isHlsSong(song)
}

/** 把落盘的位置夹成「这一首还放得下去的位置」；接近末尾按 0（一按播放就结束不叫恢复） */
function restoredPositionFor(seconds: number, duration: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0
  if (duration > 0 && seconds > duration - PROGRESS_RESTART_MARGIN_S) return 0
  return seconds
}

/** 当前这一首的进度补丁；不该记时返回 null */
function buildPositionPatch(): Pick<AppSettings, 'lastPosition' | 'lastPositionSongId'> | null {
  if (!remembersProgress()) return null
  const { currentTime, currentSong } = playerCore.getState()
  const song = currentSong()
  if (!song || !canRestorePosition(song)) return null
  if (!Number.isFinite(currentTime) || currentTime <= 0) return null
  return { lastPosition: currentTime, lastPositionSongId: song.id }
}

function clearPositionTimer(): void {
  if (positionTimer === null) return
  window.clearTimeout(positionTimer)
  positionTimer = null
}

/** 播放中把进度排上（5 秒一跳）；已有排程就不再排 */
function schedulePositionPersist(): void {
  if (positionTimer !== null) return
  positionTimer = window.setTimeout(() => {
    positionTimer = null
    void persistPositionNow()
  }, PROGRESS_PERSIST_INTERVAL_MS)
}

/** 立刻把进度写到盘上：暂停 / 拖动进度 / 退出 / 定时到点 */
function persistPositionNow(): Promise<void> {
  clearPositionTimer()
  const patch = buildPositionPatch()
  if (!patch) return Promise.resolve()
  return useSettings.getState().patch(patch)
}

/**
 * 把挂着的写盘立刻发出去（退出握手、暂停 / 拖动进度 / 一首播完都用它）。
 *
 * ★ 返回的 promise 在**主进程真的写完**之后 resolve —— 退出握手要等它再回执。
 * ★ 音量另有 400ms 合并写（拖动时每帧一次，直接写会把主进程拖死）；这里把那颗定时器
 *   一并撤掉，音量与队列合成**一次** patch，退出只写一次盘。
 * ★ 投送期间滑条控的是**音箱**音量，不能当成用户的本机偏好存下来（见 setVolume 的说明）。
 */
export function flushSessionState(): Promise<void> {
  const patch: Partial<AppSettings> = {}
  clearQueueTimer()
  const queuePatch = buildQueuePatch()
  if (queuePatch) Object.assign(patch, queuePatch)
  if (!castBridge) {
    if (volumePersistTimer !== null) {
      window.clearTimeout(volumePersistTimer)
      volumePersistTimer = null
    }
    patch.volume = playerCore.getState().volume
  }
  // 进度也在这一笔里：退出时「最后停在哪儿」与队列同样重要
  clearPositionTimer()
  const positionPatch = buildPositionPatch()
  if (positionPatch) Object.assign(patch, positionPatch)
  if (Object.keys(patch).length === 0) return Promise.resolve()
  return useSettings.getState().patch(patch)
}

playerCore.subscribe((state) => {
  /*
   * 这里**不按登录态早退**：免登录的那一趟也要记本机文件队列（那一份只属于它）。
   * 「别拿本机播放列表改写在线队列」那条规矩由 buildOnlineQueuePatch 自己守（见那里的注释）。
   */
  const last = queuedQueueSignature
  if (
    last &&
    last.queue === state.queue &&
    last.cursor === state.cursor &&
    last.context === state.context
  ) {
    return
  }
  queuedQueueSignature = { queue: state.queue, cursor: state.cursor, context: state.context }
  if (queueTimer !== null) return
  queueTimer = window.setTimeout(() => {
    queueTimer = null
    const patch = buildQueuePatch()
    if (patch) void useSettings.getState().patch(patch)
  }, QUEUE_PERSIST_DEBOUNCE_MS)
})

/* ─────────────────────── 系统媒体控件接线 ─────────────────────── */

export function installMediaSessionHandlers(): () => void {
  if (!('mediaSession' in navigator)) return () => undefined
  const session = navigator.mediaSession
  const player = playerCore.getState()

  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => void player.toggle()],
    ['pause', () => player.pause()],
    ['previoustrack', () => void player.previous()],
    ['nexttrack', () => void player.next(false)],
    ['seekbackward', (details) => player.seekBy(-(details.seekOffset ?? 10))],
    ['seekforward', (details) => player.seekBy(details.seekOffset ?? 10)],
    [
      'seekto',
      (details) => {
        if (details.seekTime != null) player.seek(details.seekTime)
      }
    ],
    ['stop', () => player.pause()]
  ]

  for (const [action, handler] of handlers) {
    try {
      session.setActionHandler(action, handler)
    } catch {
      /* 个别动作在该平台上不支持，跳过 */
    }
  }

  return () => {
    for (const [action] of handlers) {
      try {
        session.setActionHandler(action, null)
      } catch {
        /* 同上 */
      }
    }
  }
}

/** 当前歌曲 / 播放状态变化时刷新系统媒体控件与托盘 */
export function installNowPlayingSync(): () => void {
  let lastKey = ''
  const sync = (): void => {
    const state = playerCore.getState()
    const raw =
      state.cursor >= 0 && state.cursor < state.order.length
        ? state.queue[state.order[state.cursor]]
        : null
    if (!raw) return
    const song = songInfoOf(raw)
    // key 带上展示字段：元数据迟到时（封面/歌名补上）媒体控件与托盘也要跟着换
    const key = `${song.id}:${song.title}:${song.artist}:${song.cover_url}:${state.playing}`
    if (key === lastKey) return
    lastKey = key
    updateMediaSession(song, state.playing)
    void window.songloft.tray.update({
      title: song.title,
      artist: song.artist,
      playing: state.playing,
      favorite: false
    })
  }
  const offPlayer = playerCore.subscribe(sync)
  const offInfo = useSongInfo.subscribe(sync)
  return () => {
    offPlayer()
    offInfo()
  }
}

/**
 * 把音量 / 播放模式同步给 audio 元素。
 *
 * 由宿主在设置读完之后调一次（主窗口的 App 启动编排）。必须赶在第一次起播之前 ——
 * 否则第一首歌会按默认音量出声。
 */
export function primeAudio(): void {
  const settings = useSettings.getState().settings
  audio.volume = settings.volume
  playerCore.setState({ volume: settings.volume, playMode: settings.playMode })
}

export { audio as audioElement }
