/**
 * 设置页的「档位 ↔ 实值」映射、`uiSettings` 归一、恢复默认的保留键，以及顶层镜像对齐。
 *
 * ★ 为什么单独一个文件、且必须是纯函数：同一套规则有三处消费者 ——
 *   主进程读盘 / 合并时归一（store.ts）、渲染层提交前映射成 AppSettings（useSettingsPane）、
 *   以及单测。以前映射表散在渲染层（主进程看不见），于是 `uiSettings` 与顶层可以不打架地
 *   各自漂移（缓存上限默认 5 GB vs 1 GB 就是这么来的）。
 * ★ 这里**不 import electron / DOM**，两边都能直接用。
 */
import {
  DEFAULT_SETTINGS,
  DEFAULT_UI_SETTINGS,
  UI_BOOLEAN_KEYS,
  UI_SETTING_RANGES,
  type AppSettings,
  type ClientUiSettings,
  type SkinId,
  type UiRangeKey
} from './ipc'
import type { PlaylistMode } from './types'

/** 音质档位（设置页下拉顺序）→ 传给后端的码率字符串 */
export const QUALITY_VALUES = ['original', '320', '192', '128'] as const

/** 「客户端更新方式」三档（设置页下拉顺序） */
export const UPDATE_MODE_VALUES = ['check', 'off', 'download'] as const

/** 自动扫描间隔档位（秒）；下标即 uiSettings.scanInterval 的档位值，0 = 关闭 */
export const SCAN_SECONDS = [0, 600, 1800, 3600, 10_800, 21_600, 43_200, 86_400] as const

/** 扫描后自动建歌单的口径（uiSettings.autoPlaylist 1–3 对应前三档，0 = 关闭） */
export const PLAYLIST_MODE_VALUES: readonly PlaylistMode[] = ['directory', 'top_level', 'bubble_up']

/** 服务端日志级别档位 */
export const LOG_LEVELS = ['warn', 'error', 'info', 'debug'] as const

const MB = 1024 ** 2

/** 客户端缓存上限的下限 / 上限（字节）。0 另有含义 = 不限制，不走这两个边界 */
export const CLIENT_CACHE_LIMIT_MIN = 64 * MB
export const CLIENT_CACHE_LIMIT_MAX = 1024 ** 4

/**
 * 旧版缓存上限的档位值（0–3）：**只用于迁移旧配置**。
 *
 * 现在的权威是 `clientCacheLimit`（字节），自定义大小无法表达成档位；
 * 换键名而不是改语义，是为了让旧值 `3` 不会被当成「3 字节」。
 */
export const CLIENT_CACHE_PRESETS = [0, 1024 ** 3, 5 * 1024 ** 3, 10 * 1024 ** 3] as const

/** 把用户给的字节数收进合法范围：按 MB 取整，0 = 不限制 */
export function clampCacheLimit(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0
  const rounded = Math.round(bytes / MB) * MB
  return Math.min(CLIENT_CACHE_LIMIT_MAX, Math.max(CLIENT_CACHE_LIMIT_MIN, rounded))
}

/** 档位数组的越界兜底：坏值一律落第 0 档，不让 `undefined` 漏到消费方 */
function at<T>(list: readonly T[], index: number): T {
  const i = Number.isFinite(index) ? Math.round(index) : 0
  return list[Math.min(list.length - 1, Math.max(0, i))]
}

/** 旧配置里可能出现的键（现在的类型里已经没有了） */
type LegacyUiSettings = Partial<ClientUiSettings> & { clientCacheMax?: unknown }

/**
 * 把盘上读回来的 `uiSettings` 归一成合法值：**构造新对象**，缺项按默认补、非法值剔除。
 *
 * ★ 引用类型（`excludedDirs`）逐层拷贝：`DEFAULT_UI_SETTINGS` 是模块级常量，
 *   共享数组的话「reset 后改一处」会串到全进程的默认值上。
 * ★ 旧键 `clientCacheMax`（0–3 档）在这里一次性搬到 `clientCacheLimit`（字节）；
 *   因为返回的是新对象，旧键写出时自然消失。
 */
export function normalizeUiSettings(raw?: LegacyUiSettings): ClientUiSettings {
  const out: ClientUiSettings = {
    ...DEFAULT_UI_SETTINGS,
    excludedDirs: DEFAULT_UI_SETTINGS.excludedDirs.map((list) => [...list])
  }
  if (!raw || typeof raw !== 'object') return out

  // 档位类（整数字面量表）
  const num = (key: UiRangeKey): void => {
    const value = raw[key]
    const [min, max] = UI_SETTING_RANGES[key]
    if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = Math.min(max, Math.max(min, Math.round(value)))
    }
  }
  Object.keys(UI_SETTING_RANGES).forEach((key) => num(key as UiRangeKey))

  for (const key of UI_BOOLEAN_KEYS) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key]
  }

  const SKINS: readonly SkinId[] = ['default', 'forest', 'sun', 'sakura', 'ocean', 'graphite']
  if (SKINS.includes(raw.theme as SkinId)) out.theme = raw.theme as SkinId
  if (raw.themeMode === 'light' || raw.themeMode === 'dark' || raw.themeMode === 'auto') {
    out.themeMode = raw.themeMode
  }
  // 主题色只认 #rrggbb（color input 的产物）；别的写法一律回落「跟随皮肤」
  if (typeof raw.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.accent)) {
    out.accent = raw.accent
  }
  // 最近自定义主题色（持久化记忆值，见 ClientUiSettings.lastAccent）：同一条 hex 规则
  if (typeof raw.lastAccent === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.lastAccent)) {
    out.lastAccent = raw.lastAccent
  }
  // 底色 / 文字色的记忆值，同一条 hex 规则（明暗各一份）
  for (const key of [
    'lastSurfaceLight',
    'lastSurfaceDark',
    'lastInkLight',
    'lastInkDark'
  ] as const) {
    const value = raw[key]
    if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) out[key] = value
  }
  // 迁移兜底：lastAccent 字段晚于 accent 存在 —— 旧配置里自定义过主题色（accent 非空）
  // 但记忆值还没来得及写。首次读盘时补记，否则之后切到「跟随主题」清掉 accent，
  // 那份历史自定义色就永久丢了（取色块从此再也显不出来）。
  if (out.lastAccent === '' && out.accent !== '') out.lastAccent = out.accent
  // 同款兜底 ×4：种子有值（自定义过底色 / 文字色）而记忆值缺失 → 首次读盘补记
  if (out.lastSurfaceLight === '' && out.surfaceLight !== '')
    out.lastSurfaceLight = out.surfaceLight
  if (out.lastSurfaceDark === '' && out.surfaceDark !== '') out.lastSurfaceDark = out.surfaceDark
  if (out.lastInkLight === '' && out.inkLight !== '') out.lastInkLight = out.inkLight
  if (out.lastInkDark === '' && out.inkDark !== '') out.lastInkDark = out.inkDark
  // 自定义底色 / 文字色种子，同一条规则（明亮 / 暗黑各一份）
  for (const key of ['surfaceLight', 'surfaceDark', 'inkLight', 'inkDark'] as const) {
    const value = raw[key]
    if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) out[key] = value
  }
  // 界面缩放：连续倍率，越界 clamp（旧配置的 density 档位串不认，自然回落默认 1）
  if (typeof raw.uiScale === 'number' && Number.isFinite(raw.uiScale)) {
    out.uiScale = Math.min(1.5, Math.max(0.75, raw.uiScale))
  }
  if (Array.isArray(raw.excludedDirs) && raw.excludedDirs.length === 3) {
    const lists = raw.excludedDirs
    if (
      lists.every((list) => Array.isArray(list) && list.every((item) => typeof item === 'string'))
    ) {
      out.excludedDirs = lists.map((list) => [...list])
    }
  }
  /*
   * 客户端缓存上限：新键（字节）优先；缺失时才读旧档位键。
   * 两者都缺失 / 都不合法 → 保持 DEFAULT_UI_SETTINGS 的默认值。
   * ★ 负数是坏值而不是「不限制」：只有显式的 0 才表示不限 —— 把 -1 当成
   *   「没有上限」等于让一处手改配置的文件把防护卸掉。
   */
  const limit = raw.clientCacheLimit
  if (typeof limit === 'number' && Number.isFinite(limit) && limit >= 0) {
    out.clientCacheLimit = clampCacheLimit(limit)
  } else if (typeof raw.clientCacheMax === 'number' && Number.isFinite(raw.clientCacheMax)) {
    const index = Math.round(raw.clientCacheMax)
    // 档位越界不猜：旧配置写着 9 这种值时回落默认，而不是「最接近的那一档」
    if (index >= 0 && index < CLIENT_CACHE_PRESETS.length) {
      out.clientCacheLimit = CLIENT_CACHE_PRESETS[index]
    }
  }
  // cachePath/cacheMax/cacheFormat 已从 uiSettings 移除：服务端缓存配置的权威来源
  // 是后端 /cache-manage/config（旧配置文件里的这几个键读盘时直接丢弃）
  return out
}

/**
 * 「恢复默认」**不重置**的键：会话 / 记录 / 插件来源 / 上次服务器。
 *
 * ★ 它们是数据不是选项 —— 界面上没有任何一处能「调」它们，清掉却有真实副作用：
 *   最近播放整页空掉、重启后当前播放会话没了、`githubInstalls` 丢了会让商店把
 *   自家插件判成「入口冲突」（见 shared/ipc.ts 的说明）。
 * ★ 用白名单列出「保留」而不是「重置」：以后给 AppSettings 加字段，默认行为是回默认值，
 *   漏写只会少保留一项，不会把数据误删。
 */
export const RESET_PRESERVE_KEYS = [
  'activeServerUrl',
  'lastQueue',
  'lastQueueIndex',
  'lastQueueContext',
  'lastPosition',
  'lastPositionSongId',
  'lastLocalQueue',
  'lastLocalQueueIndex',
  'lastPane',
  'recentSongIds',
  'recentLocalPaths',
  'githubInstalls',
  // 界面状态（视图档 / 侧栏形态）：同样不是设置页的选项，复位时保留现场
  'viewModes',
  'sidebarCollapsed',
  'extensionSidebarState'
] as const satisfies readonly (keyof AppSettings)[]

/**
 * 恢复默认：选项回出厂值，`RESET_PRESERVE_KEYS` 原样保留。
 *
 * ★ `uiSettings` 必须是**新对象**：`DEFAULT_SETTINGS.uiSettings` 就是模块常量
 *   `DEFAULT_UI_SETTINGS`，主进程 `getSettings()` 又是浅拷贝 —— 直接引用它，
 *   之后任何一处写嵌套字段都会污染全进程的「默认值」（reset 第二次就不准了）。
 */
export function resetAppSettings(current: AppSettings): AppSettings {
  const preserved: Partial<AppSettings> = {}
  for (const key of RESET_PRESERVE_KEYS) {
    ;(preserved as Record<string, unknown>)[key] = current[key]
  }
  const next: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...preserved,
    uiSettings: normalizeUiSettings(undefined)
  }
  alignTopLevel(next)
  return next
}

/**
 * 外观几项：`uiSettings` 是权威，`AppSettings` 顶层只是消费镜像。
 *
 * ★ 为什么要「每次合并完都对齐」：顶层是给播放核心与 `useSettings.applyToDocument`
 *   （`<html>` 上 data-theme / data-mode 的唯一写入者）读的，而它自己不会跟着 uiSettings 动 ——
 *   只 patch `uiSettings` 的调用（服务端拉回偏好、恢复默认）不会顺带写顶层，于是
 *   皮肤 / 明暗会停在旧值上，表现为「服务端换了皮肤，本地界面不变，重启才跟上」。
 * ★ 老配置里顶层 accent 还可能残留旧 UI「自定义主题色」的值：权威在 uiSettings（归一后
 *   默认空 = 跟随皮肤），这里对齐顺带把它清掉 —— 否则它会作为幽灵值在启动瞬间 inline
 *   钉死 accent 三色，切皮肤时图标 / tag / 播放条全不跟随。
 * ★ 顶层的旧键留在文件里无害 —— patch 是合并不删键，且已没有按旧语义读它的路径。
 */
function alignAppearance(settings: AppSettings): void {
  // 皮肤与明暗：与渲染层 useSettingsPane.toAppPatch 的那两行是同一条映射
  settings.skin = settings.uiSettings.theme
  settings.theme =
    settings.uiSettings.themeMode === 'auto' ? 'system' : settings.uiSettings.themeMode
  // 主题色 / 跟随封面 / 界面缩放
  settings.accent = settings.uiSettings.accent
  settings.accentFromCover = settings.uiSettings.accentFromCover
  settings.uiScale = settings.uiSettings.uiScale
  // 自定义底色 / 文字色种子
  settings.surfaceLight = settings.uiSettings.surfaceLight
  settings.surfaceDark = settings.uiSettings.surfaceDark
  settings.inkLight = settings.uiSettings.inkLight
  settings.inkDark = settings.uiSettings.inkDark
}

/**
 * 「档位 ↔ 实值」那 7 项：消费方（播放核心 / Chromium 启动参数 / 关窗行为 / 窗口形态）
 * 读的都是顶层，权威在 uiSettings。
 *
 * ★ 与 alignAppearance 分开写只是可读性：一个管外观 token，一个管行为。调用点应当两个都做
 *   （见 `alignTopLevel`），否则 reset 之后顶层的 `localCacheMaxSize` 会停在旧值上，
 *   界面显示 5 GB 而 Chromium 实拿 1 GB。
 * ★ 不碰 `volume` / `playMode`：它们只有播放核心会写（拖动音量、切模式），
 *   由播放核心单向落盘，这里反向写会把用户当场调的值顶掉。
 */
export function alignDerivedTopLevel(settings: AppSettings): void {
  const ui = settings.uiSettings
  settings.quality = at(QUALITY_VALUES, ui.quality)
  settings.volumeNormalize = ui.normalize
  settings.allowInsecureTls = ui.skipTlsVerify
  settings.localCacheMaxSize = clampCacheLimit(ui.clientCacheLimit)
  settings.updateMode = at(UPDATE_MODE_VALUES, ui.updateMode)
  settings.closeToTray = ui.trayIcon
  settings.miniAlwaysOnTop = ui.miniAlwaysOnTop
}

/** 顶层镜像的完整对齐（外观 + 行为）。主进程在读盘、合并、恢复默认三处都调它。 */
export function alignTopLevel(settings: AppSettings): void {
  alignAppearance(settings)
  alignDerivedTopLevel(settings)
}
