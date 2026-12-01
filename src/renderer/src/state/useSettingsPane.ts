/**
 * 设置页（原型 1:1 那一屏）与真实配置的桥。
 *
 * UI 继续用 `Settings` 的档位值；这里负责：
 *   1. 提交前校验（空值 / 非法档位直接抛错，由页面 toast 提示并回滚）；
 *   2. 把档位映射到 AppSettings 与后端 `/settings/*`，一次改动两边同步；
 *   3. 用主进程回传的整份配置刷新界面与外观，做到改完立即生效；
 *   4. 写操作串行化 + 请求代号：并发点多个开关时不会出现旧响应盖掉新值。
 */
import { create } from 'zustand'

import type { ApiClient } from '@/api/client'
import {
  getAutoScan,
  getHlsProxyEnabled,
  getLogLevel,
  getScanAutoCreatePlaylists,
  getScanAutoFingerprint,
  getScanPlaylistMode,
  getScanTitleSource,
  getTagSyncToFile,
  getVolumeNormalize,
  setAutoScan,
  setHlsProxyEnabled,
  setLogLevel,
  setScanAutoCreatePlaylists,
  setScanAutoFingerprint,
  setScanPlaylistMode,
  setScanTitleSource,
  setTagSyncToFile,
  setVolumeNormalize
} from '@/api/endpoints'
import type { AutoScanSetting } from '@shared/types'
import { UI_BOOLEAN_KEYS, UI_SETTING_RANGES, type AppSettings, type UiRangeKey } from '@shared/ipc'
import {
  LOG_LEVELS,
  PLAYLIST_MODE_VALUES,
  QUALITY_VALUES,
  SCAN_SECONDS,
  UPDATE_MODE_VALUES
} from '@shared/ui-settings'
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings'
import { requireClient, tryClient } from './useAuth'
import { useSettings } from './useSettings'

const errText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** 服务端项：这些键改动时要同步调后端；其余只落本地 config.json */
const SERVER_KEYS = [
  'normalize',
  'autoPlaylist',
  'titleSource',
  'scanInterval',
  'fingerprint',
  'writeTags',
  'hlsProxy',
  'logLevel'
] as const satisfies readonly (keyof Settings)[]

function validate(patch: Partial<Settings>): void {
  for (const [key, [min, max]] of Object.entries(UI_SETTING_RANGES)) {
    const value = patch[key as UiRangeKey]
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`${key} 必须是数字`)
    }
    if (value < min || value > max || !Number.isInteger(value)) {
      throw new Error(`${key} 超出可选范围（${min}–${max}）`)
    }
  }
  for (const key of UI_BOOLEAN_KEYS) {
    const value = patch[key]
    if (value !== undefined && typeof value !== 'boolean') throw new Error(`${key} 只能是开或关`)
  }
  if (
    patch.theme !== undefined &&
    !(patch.theme in { default: 1, forest: 1, sun: 1, sakura: 1, ocean: 1, graphite: 1 })
  ) {
    throw new Error('皮肤不合法')
  }
  if (patch.themeMode !== undefined && !['light', 'dark', 'auto'].includes(patch.themeMode)) {
    throw new Error('明暗模式不合法')
  }
  if (
    patch.accent !== undefined &&
    patch.accent !== '' &&
    !/^#[0-9a-fA-F]{6}$/.test(patch.accent)
  ) {
    throw new Error('主题色必须是 #rrggbb 形式，或空串（跟随皮肤）')
  }
  // 自定义底色 / 文字色种子：同一条 hex 规则（空串 = 跟随预设）
  for (const key of [
    'surfaceLight',
    'surfaceDark',
    'inkLight',
    'inkDark',
    'lastAccent',
    'lastSurfaceLight',
    'lastSurfaceDark',
    'lastInkLight',
    'lastInkDark'
  ] as const) {
    const value = patch[key]
    if (value !== undefined && value !== '' && !/^#[0-9a-fA-F]{6}$/.test(value)) {
      throw new Error(`${key} 必须是 #rrggbb 形式，或空串`)
    }
  }
  if (patch.uiScale !== undefined) {
    const value = patch.uiScale
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error('界面缩放必须是数字')
    }
    if (value < 0.75 || value > 1.5) throw new Error('界面缩放超出范围（75%–150%）')
  }
  if (patch.excludedDirs !== undefined) {
    const dirs = patch.excludedDirs
    if (
      !Array.isArray(dirs) ||
      dirs.length !== 3 ||
      !dirs.every((list) => Array.isArray(list) && list.every((v) => typeof v === 'string'))
    ) {
      throw new Error('排除目录格式不合法')
    }
  }
}

/** 档位 → AppSettings：语义重合的字段同时写，播放器 / 窗口 / 外观才会当场跟着变 */
function toAppPatch(settings: Settings): Partial<AppSettings> {
  return {
    uiSettings: settings,
    skin: settings.theme,
    theme: settings.themeMode === 'auto' ? 'system' : settings.themeMode,
    // 外观三项同名双写：applyToDocument（useSettings）读的是顶层那一份，
    // 而权威在 uiSettings —— 主进程读盘时会把顶层对齐回 uiSettings（见 store.ts load）
    accent: settings.accent,
    accentFromCover: settings.accentFromCover,
    uiScale: settings.uiScale,
    // 自定义底色 / 文字色种子同名双写（消费见 useSettings 的派生，权威在 uiSettings）
    surfaceLight: settings.surfaceLight,
    surfaceDark: settings.surfaceDark,
    inkLight: settings.inkLight,
    inkDark: settings.inkDark,
    // 音量与播放模式**不再双写**：真源是 AppSettings 顶层（播放核心随时 patch 落盘），
    // 设置页已无对应入口，uiSettings 里的镜像字段也已删除
    quality: QUALITY_VALUES[settings.quality],
    volumeNormalize: settings.normalize,
    allowInsecureTls: settings.skipTlsVerify,
    // 缓存上限在 uiSettings 里就是字节（权威），顶层是它的镜像，直接传
    localCacheMaxSize: settings.clientCacheLimit,
    updateMode: UPDATE_MODE_VALUES[settings.updateMode],
    closeToTray: settings.trayIcon,
    // 迷你置顶同名直传：主进程的窗口形态切换（window-form.ts）只读顶层那一份
    miniAlwaysOnTop: settings.miniAlwaysOnTop
  }
}

/** 服务端项写下去；没有登录（本地模式）时 requireClient 抛错，由调用方提示 */
async function pushServer(client: ApiClient, patch: Partial<Settings>): Promise<void> {
  const jobs: Promise<unknown>[] = []
  if (patch.normalize !== undefined) {
    // 只切开关、不带响度：响度是服务端独立配置（-40~-5），硬编码会把自定义值重置掉
    jobs.push(setVolumeNormalize(client, { enabled: patch.normalize }))
  }
  if (patch.autoPlaylist !== undefined) {
    jobs.push(setScanAutoCreatePlaylists(client, patch.autoPlaylist !== 0))
    if (patch.autoPlaylist !== 0) {
      jobs.push(setScanPlaylistMode(client, PLAYLIST_MODE_VALUES[patch.autoPlaylist - 1]))
    }
  }
  if (patch.titleSource !== undefined) {
    jobs.push(setScanTitleSource(client, (['tag', 'filename'] as const)[patch.titleSource]))
  }
  if (patch.scanInterval !== undefined) {
    /*
     * 后端对 interval_seconds 无条件校验 [60, 86400]（scan.go:868），与 enabled 无关 ——
     * 「关闭」档在本地的语义是 scanInterval=0，直发 0 必 400、整包设置写不下去。
     * 关闭时改带一个合法的占位间隔（1 小时，后端默认值），enabled:false 才是真正的开关。
     */
    const seconds = patch.scanInterval === 0 ? 3600 : SCAN_SECONDS[patch.scanInterval]
    jobs.push(setAutoScan(client, { enabled: patch.scanInterval !== 0, interval_seconds: seconds }))
  }
  if (patch.fingerprint !== undefined) jobs.push(setScanAutoFingerprint(client, patch.fingerprint))
  if (patch.writeTags !== undefined) jobs.push(setTagSyncToFile(client, patch.writeTags))
  if (patch.hlsProxy !== undefined) jobs.push(setHlsProxyEnabled(client, patch.hlsProxy))
  if (patch.logLevel !== undefined) jobs.push(setLogLevel(client, LOG_LEVELS[patch.logLevel]))
  await Promise.all(jobs)
}

/**
 * 把服务端那几项拉回来，覆盖本地档位（服务端是这些项的权威来源）。
 *
 * ★ 只能由 `syncServer` 在**会话就位之后**调用（App.tsx 里那条按 authStatus 的 effect）。
 *   以前它挂在 `load()` 里，而 `load()` 是 App 一挂载就跑的 —— 那时 bootstrap 刚建好
 *   client、还没装 token（中间夹着 applyServerTlsPolicy 那一趟 IPC），于是这 9 个请求
 *   全是无 Authorization 的裸请求，浏览器控制台刷出一整屏 401，且 401 会走到
 *   onAuthLost 把落盘凭据抹掉（下一次启动就成了未登录）。
 */
async function pullServer(base: Settings): Promise<Settings> {
  const client = requireClient()
  const [normalize, autoCreate, mode, titleSource, autoScan, fingerprint, writeTags, hls, level] =
    await Promise.all([
      getVolumeNormalize(client),
      getScanAutoCreatePlaylists(client),
      getScanPlaylistMode(client),
      getScanTitleSource(client),
      getAutoScan(client),
      getScanAutoFingerprint(client),
      getTagSyncToFile(client),
      getHlsProxyEnabled(client),
      getLogLevel(client)
    ])
  const interval = (autoScan as AutoScanSetting).interval_seconds
  /*
   * 服务端是权威来源，但可能是前端档位表之外的值（如有人手调过配置）——
   * 找不到对应档位时回退默认的 1 小时档（3），不能落 0（那是「关闭」档）。
   */
  const found = SCAN_SECONDS.indexOf(interval as (typeof SCAN_SECONDS)[number])
  const intervalIdx = autoScan.enabled ? (found >= 1 ? found : 3) : 0
  return {
    ...base,
    normalize: normalize.enabled,
    autoPlaylist: autoCreate ? Math.max(1, PLAYLIST_MODE_VALUES.indexOf(mode) + 1) : 0,
    titleSource: titleSource === 'filename' ? 1 : 0,
    scanInterval: intervalIdx,
    fingerprint,
    writeTags,
    hlsProxy: hls,
    logLevel: Math.max(0, LOG_LEVELS.indexOf(level))
  }
}

/**
 * 「恢复默认」的两半结果：本机永远成功（失败会抛错），这一份说的是**服务端那一半**。
 *
 * `skipped` 不是失败 —— 免登录的本地模式下根本没有服务端设置可复位。
 */
export interface SettingsResetResult {
  server: 'ok' | 'skipped' | 'failed'
  /** server === 'failed' 的原因，直接进提示条 */
  error?: string
}

interface SettingsPaneState {
  settings: Settings
  loaded: boolean
  /** 只读本机 config.json：**不碰网络**，启动即可跑（服务端项走 syncServer） */
  load: () => Promise<void>
  /**
   * 把服务端那几项拉回来并落盘。调用方保证「已登录」（App.tsx 按 authStatus 触发）——
   * 没有会话 / 还没有 token 时发出去只会是 401，见 pullServer 的说明。
   */
  syncServer: () => Promise<void>
  update: (patch: Partial<Settings>) => Promise<void>
  /**
   * 恢复默认：本机选项 + 服务端那 8 项。
   *
   * 本机复位失败会抛错（调用方回滚提示）；服务端同步失败**不**抛 —— 本机确实已经复位了，
   * 调用方按 `server` 字段给出「本地已恢复，服务端未同步」的分级提示。
   */
  reset: () => Promise<SettingsResetResult>
  /** 别的窗口改了配置（主进程 settings:changed 推来） */
  apply: (app: AppSettings) => void
}

let writes: Promise<unknown> = Promise.resolve()
let generation = 0

/** 写操作排队：main 的 patch 是「读盘→合并→写盘」，并发 invoke 会互相覆盖 */
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writes.then(task, task)
  writes = run.catch(() => undefined)
  return run
}

export const useSettingsPane = create<SettingsPaneState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,

  load: () =>
    enqueue(async () => {
      const app = await window.songloft.settings.get()
      useSettings.getState().apply(app)
      set({ settings: app.uiSettings ?? DEFAULT_SETTINGS, loaded: true })
    }),

  syncServer: () =>
    enqueue(async () => {
      // 服务端项在后台对齐；服务不可达时保留磁盘上的值，不影响页面可用
      const ui = await pullServer(get().settings)
      const merged = await window.songloft.settings.patch({ uiSettings: ui })
      useSettings.getState().apply(merged)
      set({ settings: merged.uiSettings ?? ui, loaded: true })
    }),

  update: (patch) =>
    enqueue(async () => {
      validate(patch)
      const before = get().settings
      const next = { ...before, ...patch }
      const seq = ++generation
      // 乐观更新：开关/滑块当场响应，不等 IPC 往返
      set({ settings: next })

      try {
        if (SERVER_KEYS.some((key) => key in patch)) {
          await pushServer(requireClient(), patch)
        }
        const app = await window.songloft.settings.patch(toAppPatch(next))
        // 过期响应只写盘，不回写 UI（后面还有更新的请求在排队）
        if (seq === generation) {
          useSettings.getState().apply(app)
          set({ settings: app.uiSettings ?? next, loaded: true })
        }
      } catch (error) {
        if (seq === generation) set({ settings: before })
        throw error
      }
    }),

  reset: () =>
    enqueue(async () => {
      const before = get().settings
      const seq = ++generation
      set({ settings: DEFAULT_SETTINGS })
      try {
        const app = await window.songloft.settings.reset()
        if (seq === generation) {
          useSettings.getState().apply(app)
          set({ settings: app.uiSettings ?? DEFAULT_SETTINGS })
        }
      } catch (error) {
        if (seq === generation) set({ settings: before })
        throw error
      }
      /*
       * ── 服务端那一半 ────────────────────────────────────────────────────
       * 这 8 项（归一化 / 自动歌单 / 标题来源 / 扫描间隔 / 指纹 / 写标签 / HLS 代理 /
       * 日志级别）的权威在后端：只改本地的话，下一次启动的 syncServer 会把服务端旧值
       * 拉回来盖掉界面，等于「恢复默认」静默回滚。
       * ★ 推送放在本机复位成功**之后**，失败也不回滚本机 —— 本机确实已经回到默认值，
       *   把结果交给页面去分级提示，比谎报整次失败有用。
       * ★ 未登录（本地模式）跳过：没有服务端设置可复位，报错反而吓人。
       */
      const client = tryClient()
      if (!client) return { server: 'skipped' }
      try {
        await pushServer(client, DEFAULT_SETTINGS)
        return { server: 'ok' }
      } catch (error) {
        return { server: 'failed', error: errText(error) }
      }
    }),

  apply: (app) => {
    useSettings.getState().apply(app)
    set({ settings: app.uiSettings ?? get().settings, loaded: true })
  }
}))
