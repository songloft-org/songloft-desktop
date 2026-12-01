/**
 * 插件宿主桥的**协议层**：对应原 renderer 的 `plugin-host-dispatch.ts`。
 *
 * Lynx 插件在 Electron 里走的是 WebView 回退页（web-core + `main.web.bundle`），
 * 插件 SDK 通过 `SongloftPluginBridge` 发出 host-call；后端注入的 shim 把它转成
 * `songloft-host-call` postMessage。宿主必须按原 renderer 的口径回
 * `songloft-host-reply`，并主动推 `songloft-player-state` / `songloft-theme`。
 *
 * 本文件只做**纯协议**：状态快照的形状、host-call 的分发与回复；webview 的消息管道
 * 和注入时机在 `components/ExtendedMode.tsx`。这样协议可以脱离 Electron 单测。
 *
 * ★ `plugin.*`（apiRequest / socket / navigation / openUrl / resourceUrl）由后端 shim
 *   在页面内直接处理，**不会**到这里；这里只认 `host.*` 与 `player.*`。
 */
import { PLAY_MODES, type PlaybackContext, type PlayMode, type Song } from '../../../shared/types'

/** 插件发来的 host-call 信封（与 shim / common.js 一致） */
export interface PluginHostRequest {
  id?: unknown
  ns?: string
  method?: string
  params?: Record<string, unknown>
}

/** 回给插件的结果，包成 `songloft-host-reply` */
export interface PluginHostReply {
  ok: boolean
  data?: unknown
  error?: string
}

/** 快照需要的播放器字段：比整个 PlayerState 窄，便于单测造桩 */
export interface PluginPlayerSnapshot {
  queue: Song[]
  cursor: number
  playing: boolean
  currentTime: number
  duration: number
  volume: number
  playMode: PlayMode
  context: PlaybackContext | null
  currentSong: () => Song | null
}

/** host-call 需要调动的播放器动作 */
export interface PluginPlayerControls {
  playSongs: (songs: Song[], startIndex?: number, context?: PlaybackContext | null) => Promise<void>
  toggle: () => Promise<void>
  pause: () => void
  next: (auto?: boolean) => Promise<void>
  previous: () => Promise<void>
  seek: (seconds: number) => void
  setVolume: (volume: number) => void
  setPlayMode: (mode: PlayMode) => void
}

export interface PluginHostContext {
  /** 每次都取当前 store，不缓存：插件可能在切歌后很久才发 getState */
  getPlayer: () => PluginPlayerSnapshot & PluginPlayerControls
  /** 按 id 取真歌曲；setQueue / play(id) 需要 Song 对象而不是裸 id */
  resolveSongs: (ids: number[]) => Promise<Song[]>
  /** 报给插件的宿主版本 */
  version?: string
}

/**
 * 播放器状态 → 插件看到的 JSON（字段名对齐原 renderer 的 `playerStateToJson`）。
 *
 * ★ 桌面端的 `currentTime` 已经是**秒**，不要再除 1000（原 Lynx 客户端是毫秒）。
 * ★ 桌面端没有 `sourcePlaylistId` 字段，从 `context`（`{type:'playlist',key:'12'}`）派生；
 *   非歌单上下文给 null，插件据此判断是否要显示「来自歌单」。
 */
export function pluginPlayerState(player: PluginPlayerSnapshot) {
  const song = player.currentSong()
  const playlistId =
    player.context?.type === 'playlist' && /^\d+$/.test(player.context.key)
      ? Number(player.context.key)
      : null
  return {
    queue: player.queue.map((row) => ({
      id: row.id,
      title: row.title,
      artist: row.artist ?? '',
      album: row.album ?? '',
      duration: row.duration
    })),
    current_index: player.cursor,
    current_song: song ? { id: song.id, title: song.title, artist: song.artist ?? '' } : null,
    is_playing: player.playing,
    current_time: player.currentTime,
    duration: song?.duration ?? 0,
    volume: player.volume,
    play_mode: player.playMode,
    source_playlist_id: playlistId
  }
}

/**
 * 宿主 → 扩展的「**音频焦点**」事件：告诉扩展本机的声音此刻归谁。
 *
 * ★ 为什么要有它：扩展页与音乐面是两个同时活着的渲染面（切回音乐面时扩展面只是
 *   `display:none`），扩展自己放视频时不会知道音乐在响，音乐起播时也不知道扩展在放。
 *   客户端**不做整页静音**（那会让扩展「看起来在放、其实没声」），只把归属变化如实告诉它，
 *   由扩展决定要不要收手 —— 这是「只请求、不代劳」的显式取舍，见 state/audio-focus。
 * ★ 载荷：`music` = 音乐接管了本机声音（扩展宜暂停）；`idle` = 音乐让出来了（扩展可恢复）。
 * ★ 与 `playerState` 走同一条推送通道（`window.__songloftHostBridge.push`），**扩展可以
 *   完全不理会**：不处理就等于放弃让路，客户端不会因此做任何强制手段。
 */
export type AudioFocusPayload = 'music' | 'idle'

/** 事件名（与 `playerState` / `theme` 并列，写死在注入脚本的 push 上） */
export const AUDIO_FOCUS_EVENT = 'audioFocus'

/** 生成推送脚本。放在协议层是为了让它可单测，且推送口径只有这一处 */
export function audioFocusScript(payload: AudioFocusPayload): string {
  return `window.__songloftHostBridge?.push('${AUDIO_FOCUS_EVENT}', ${JSON.stringify(payload)})`
}

/**
 * 后端 auth-bridge 写进 guest 的那个 localStorage 键（见服务端 `internal/jsplugin/routes.go`）。
 *
 * ★ 它同时是插件 SDK 的**唯一** token 来源：`common.js` 的 `buildHeaders()` 每次请求都
 *   重新调 `getAuthToken()`，而 `getAuthToken()` 每次都从它读。所以 token 刷新后只要往
 *   已挂载的页面里重写一次这个键，后续请求立刻换用新 token —— 不需要重载整页。
 */
export const PLUGIN_AUTH_STORAGE_KEY = 'songloft-auth'

/**
 * 把最新 token 写进 guest 的 localStorage。
 *
 * ★ 空 token 返回空串（调用方据此跳过注入）：未登录 / 已退出时不该把 `{accessToken:''}`
 *   覆盖上去，那会让还在加载中的页面把「没有 token」当成定论。
 * ★ token 走 `JSON.stringify` 整体转义，不做字符串拼接：JWT 里可能出现的引号、反斜杠
 *   一旦漏转义，注入脚本就会变成语法错误，而失败是静默的（页面只是继续用旧 token）。
 */
export function authTokenScript(token: string): string {
  if (!token) return ''
  return `try { localStorage.setItem(${JSON.stringify(PLUGIN_AUTH_STORAGE_KEY)}, ${JSON.stringify(
    JSON.stringify({ accessToken: token })
  )}) } catch (error) {}`
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** 后端已去掉 `order` 档（队列尾接回头）。老的 Lynx 插件仍会发它，等价于桌面端的 loop */
function toPlayMode(value: unknown): PlayMode | null {
  if (value === 'order' || value === 'sequence') return 'loop'
  return typeof value === 'string' && (PLAY_MODES as readonly string[]).includes(value)
    ? (value as PlayMode)
    : null
}

export async function handlePluginHostCall(
  req: PluginHostRequest,
  ctx: PluginHostContext
): Promise<PluginHostReply> {
  try {
    const { ns, method, params = {} } = req
    if (ns === 'host') {
      if (method === 'getInfo') {
        return {
          ok: true,
          data: {
            version: ctx.version ?? '1.0.0',
            platform: 'electron',
            capabilities: ['player']
          }
        }
      }
      throw new Error(`unknown host method: ${method ?? ''}`)
    }

    if (ns !== 'player') throw new Error(`unknown namespace: ${ns ?? ''}`)
    const player = ctx.getPlayer()

    switch (method) {
      case 'getState':
        return { ok: true, data: pluginPlayerState(player) }
      case 'setQueue': {
        const ids = (Array.isArray(params.ids) ? params.ids : []).map((id) => num(id, -1))
        const songs = await ctx.resolveSongs(ids.filter((id) => id >= 0))
        if (songs.length === 0) throw new Error('no valid songs resolved')
        const startIndex = num(params.startIndex, 0)
        await player.playSongs(songs, startIndex)
        return { ok: true, data: null }
      }
      case 'play': {
        if (params.id != null) {
          const id = num(params.id, -1)
          const songs = id >= 0 ? await ctx.resolveSongs([id]) : []
          if (songs.length === 0) throw new Error('song not found')
          await player.playSongs(songs, 0)
        } else if (!player.playing) {
          await player.toggle()
        }
        return { ok: true, data: null }
      }
      case 'pause':
        if (player.playing) player.pause()
        return { ok: true, data: null }
      case 'togglePlay':
        await player.toggle()
        return { ok: true, data: null }
      case 'next':
        await player.next()
        return { ok: true, data: null }
      case 'prev':
        await player.previous()
        return { ok: true, data: null }
      case 'seek':
        player.seek(num(params.seconds, 0))
        return { ok: true, data: null }
      case 'setVolume': {
        const volume = Math.min(1, Math.max(0, num(params.volume, 1)))
        player.setVolume(volume)
        return { ok: true, data: null }
      }
      case 'setPlayMode': {
        const mode = toPlayMode(params.mode)
        if (!mode) throw new Error(`unknown play mode: ${String(params.mode)}`)
        player.setPlayMode(mode)
        return { ok: true, data: null }
      }
      default:
        throw new Error(`unknown player method: ${method ?? ''}`)
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
