import { describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS, DEFAULT_UI_SETTINGS, type AppSettings } from './ipc'
import {
  CLIENT_CACHE_LIMIT_MAX,
  CLIENT_CACHE_LIMIT_MIN,
  CLIENT_CACHE_PRESETS,
  alignDerivedTopLevel,
  clampCacheLimit,
  normalizeUiSettings,
  resetAppSettings
} from './ui-settings'

const GB = 1024 ** 3
const MB = 1024 ** 2

describe('clampCacheLimit', () => {
  it('0 / 负数 / 非数 → 0（不限制）', () => {
    for (const bad of [0, -1, -GB, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(clampCacheLimit(bad)).toBe(0)
    }
  })

  it('过小 / 过大收到合法边界', () => {
    expect(clampCacheLimit(1)).toBe(CLIENT_CACHE_LIMIT_MIN)
    expect(clampCacheLimit(CLIENT_CACHE_LIMIT_MIN - 1)).toBe(CLIENT_CACHE_LIMIT_MIN)
    expect(clampCacheLimit(CLIENT_CACHE_LIMIT_MAX * 4)).toBe(CLIENT_CACHE_LIMIT_MAX)
  })

  it('按 MB 取整（自定义大小只精确到 MB）', () => {
    expect(clampCacheLimit(3 * GB + 7 * MB + 123)).toBe(3 * GB + 7 * MB)
  })
})

describe('normalizeUiSettings 的缓存上限迁移', () => {
  it('旧档位 0–3 逐档搬到字节', () => {
    for (const [index, bytes] of CLIENT_CACHE_PRESETS.entries()) {
      expect(normalizeUiSettings({ clientCacheMax: index }).clientCacheLimit).toBe(bytes)
    }
  })

  it('缺键 / 坏档位 → 默认 5 GB', () => {
    expect(normalizeUiSettings({}).clientCacheLimit).toBe(DEFAULT_UI_SETTINGS.clientCacheLimit)
    expect(normalizeUiSettings({ clientCacheMax: 9 }).clientCacheLimit).toBe(
      DEFAULT_UI_SETTINGS.clientCacheLimit
    )
    expect(normalizeUiSettings({ clientCacheMax: 'gb' }).clientCacheLimit).toBe(
      DEFAULT_UI_SETTINGS.clientCacheLimit
    )
  })

  it('新键优先于旧档位键；写出后旧键消失', () => {
    const out = normalizeUiSettings({ clientCacheLimit: 2 * GB, clientCacheMax: 3 })
    expect(out.clientCacheLimit).toBe(2 * GB)
    expect('clientCacheMax' in out).toBe(false)
  })

  it('新键是坏值（NaN / 负数）时回落默认，而不是被当成「不限制」', () => {
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      expect(normalizeUiSettings({ clientCacheLimit: bad }).clientCacheLimit).toBe(
        DEFAULT_UI_SETTINGS.clientCacheLimit
      )
    }
  })
})

describe('resetAppSettings', () => {
  /** 一份「什么都被改过」的设置：选项 + 数据 + 界面状态 */
  const dirty = (): AppSettings => ({
    ...DEFAULT_SETTINGS,
    activeServerUrl: 'http://music.local:58091',
    lastQueue: [11, 22, 33],
    lastQueueIndex: 2,
    lastQueueContext: { type: 'playlist', key: '7' },
    lastPosition: 42,
    lastPositionSongId: 22,
    lastLocalQueue: ['/music/a.flac'],
    lastLocalQueueIndex: 0,
    lastPane: 'library',
    recentSongIds: [3, 2, 1],
    recentLocalPaths: ['/music/b.flac'],
    githubInstalls: { '/plugins/x': { repositoryId: 1, version: 'v1.0.0' } },
    viewModes: { library: 'grid' },
    sidebarCollapsed: true,
    extensionSidebarState: 'hidden',
    uiSettings: {
      ...DEFAULT_UI_SETTINGS,
      theme: 'forest',
      themeMode: 'dark',
      accent: '#123456',
      clientCacheLimit: 2 * GB,
      scanInterval: 7,
      normalize: true,
      excludedDirs: [['mine'], [], []]
    }
  })

  it('选项回到出厂值', () => {
    const out = resetAppSettings(dirty())
    expect(out.uiSettings.theme).toBe('default')
    expect(out.uiSettings.themeMode).toBe('auto')
    expect(out.uiSettings.accent).toBe('')
    expect(out.uiSettings.clientCacheLimit).toBe(DEFAULT_UI_SETTINGS.clientCacheLimit)
    expect(out.uiSettings.scanInterval).toBe(DEFAULT_UI_SETTINGS.scanInterval)
    expect(out.uiSettings.normalize).toBe(false)
    expect(out.uiSettings.excludedDirs).toEqual(DEFAULT_UI_SETTINGS.excludedDirs)
  })

  it('会话 / 记录 / 插件来源 / 上次服务器原样保留', () => {
    const before = dirty()
    const out = resetAppSettings(before)
    for (const key of [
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
      'viewModes',
      'sidebarCollapsed',
      'extensionSidebarState'
    ] as const) {
      expect(out[key]).toEqual(before[key])
    }
  })

  it('顶层镜像跟着复位（缓存上限 / 音质 / 托盘），不残留旧值', () => {
    const out = resetAppSettings(dirty())
    expect(out.localCacheMaxSize).toBe(DEFAULT_UI_SETTINGS.clientCacheLimit)
    expect(out.quality).toBe('original')
    expect(out.volumeNormalize).toBe(false)
    expect(out.allowInsecureTls).toBe(false)
    expect(out.updateMode).toBe('check')
    expect(out.closeToTray).toBe(DEFAULT_UI_SETTINGS.trayIcon)
    expect(out.miniAlwaysOnTop).toBe(DEFAULT_UI_SETTINGS.miniAlwaysOnTop)
  })

  it('uiSettings 与 excludedDirs 都是新对象（不污染模块级默认值）', () => {
    const out = resetAppSettings(dirty())
    expect(out.uiSettings).not.toBe(DEFAULT_UI_SETTINGS)
    expect(out.uiSettings.excludedDirs).not.toBe(DEFAULT_UI_SETTINGS.excludedDirs)
    out.uiSettings.excludedDirs[0].push('污染')
    expect(DEFAULT_UI_SETTINGS.excludedDirs[0]).not.toContain('污染')
  })
})

describe('alignDerivedTopLevel', () => {
  it('7 个双写项从 uiSettings 单向对齐', () => {
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      uiSettings: {
        ...DEFAULT_UI_SETTINGS,
        quality: 2,
        normalize: true,
        skipTlsVerify: true,
        clientCacheLimit: 2 * GB,
        updateMode: 2,
        trayIcon: false,
        miniAlwaysOnTop: false
      }
    }
    alignDerivedTopLevel(settings)
    expect(settings.quality).toBe('192')
    expect(settings.volumeNormalize).toBe(true)
    expect(settings.allowInsecureTls).toBe(true)
    expect(settings.localCacheMaxSize).toBe(2 * GB)
    expect(settings.updateMode).toBe('download')
    expect(settings.closeToTray).toBe(false)
    expect(settings.miniAlwaysOnTop).toBe(false)
  })

  it('不碰 volume / playMode（它们由播放核心单向落盘）', () => {
    const settings: AppSettings = { ...DEFAULT_SETTINGS, volume: 0.21, playMode: 'random' }
    alignDerivedTopLevel(settings)
    expect(settings.volume).toBe(0.21)
    expect(settings.playMode).toBe('random')
  })

  it('越界档位回落合法值（配置是用户能改的 JSON）', () => {
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      uiSettings: { ...DEFAULT_UI_SETTINGS, quality: 99, updateMode: -3 }
    }
    alignDerivedTopLevel(settings)
    expect(settings.quality).toBe('128')
    expect(settings.updateMode).toBe('check')
  })
})

describe('默认值一致性', () => {
  it('顶层 localCacheMaxSize 与 uiSettings.clientCacheLimit 同一个默认值', () => {
    expect(DEFAULT_SETTINGS.localCacheMaxSize).toBe(DEFAULT_UI_SETTINGS.clientCacheLimit)
    expect(DEFAULT_UI_SETTINGS.clientCacheLimit).toBe(5 * GB)
  })
})
