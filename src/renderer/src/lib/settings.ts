import type { ThemeId } from './data'

export type Settings = {
  theme: ThemeId
  /** 明暗形态：light 固定亮 / dark 固定暗 / auto 跟随系统（prefers-color-scheme） */
  themeMode: 'light' | 'dark' | 'auto'
  startup: number
  rememberProgress: boolean
  autoNext: boolean
  trayIcon: boolean
  volume: number
  playMode: number
  quality: number
  normalize: boolean
  autoPlaylist: number
  titleSource: number
  scanInterval: number
  fingerprint: boolean
  writeTags: boolean
  useTagTitle: boolean
  exTab: number
  cacheMax: number
  cacheFormat: number
  clientCacheMax: number
  hlsProxy: boolean
  skipTlsVerify: boolean
  updateMode: number
  logLevel: number
}

/** 出厂值：恢复默认设置直接整体替换，新增选项记得在这里补一行。 */
export const DEFAULT_SETTINGS: Settings = {
  theme: 'default',
  themeMode: 'light',
  startup: 0,
  rememberProgress: true,
  autoNext: true,
  trayIcon: true,
  volume: 100,
  playMode: 0,
  quality: 0,
  normalize: false,
  autoPlaylist: 0,
  titleSource: 0,
  scanInterval: 3, // 每 1 小时（关闭置顶的 8 档表，见 SettingsPanel 的 SCAN_INTERVAL_OPTS）
  fingerprint: true,
  writeTags: false,
  useTagTitle: true,
  exTab: 0,
  cacheMax: 4, // 5 GB（不限置顶 + 容量升序的 9 档表，见 SettingsPanel 的 CACHE_MAX_OPTS）
  cacheFormat: 0,
  clientCacheMax: 2,
  hlsProxy: false,
  skipTlsVerify: false,
  updateMode: 0,
  logLevel: 0
}
