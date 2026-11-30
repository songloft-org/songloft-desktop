/**
 * 桌面端偏好设置。
 *
 * 落在主进程的 config.json（经 preload 白名单读写），同时把「影响外观的几项」落到
 * <html> 的属性与 CSS 变量上：
 *
 *   · `data-theme` = 皮肤（六套 token，见 styles/theme.css）
 *   · `data-mode`  = 明暗（theme=system 时按系统偏好解析后写入）
 *   · 整体缩放 = 界面缩放（CSS zoom 写在 <html> 上，整窗放大 / 缩小）
 *   · 主题色 / 两个整窗不透明度 / 玻璃强度 / 歌词字色
 *
 * ★ 皮肤与明暗是**两个维度**：皮肤选哪一套配色，明暗选其中亮色还是暗色那一档。
 *   把两者合成一个字段（"dark-forest"）会让「切明暗」变成换皮肤，封面色与过渡都会抖一下。
 */
import { create } from 'zustand'

import { DEFAULT_SETTINGS, type AppSettings } from '@shared/ipc'
import { readableTextOn } from '@/lib/color'
import { isMiniWindow } from '@/lib/window-role'

interface SettingsState {
  settings: AppSettings
  loaded: boolean
  /** 当前由封面推导出的主题色（null = 用设置里的固定色 / 皮肤色） */
  coverAccent: string | null

  load: () => Promise<void>
  patch: (patch: Partial<AppSettings>) => Promise<void>
  reset: () => Promise<void>
  /**
   * 收下**别的窗口**改出来的设置（主进程推来的 settings:changed）。
   *
   * 两个窗口各有一份 settings，而皮肤 / 明暗 / 两份整窗浓度都是「一改就该两处同时变」的
   * 东西 —— 少了这一条，主窗口换皮肤时迷你条还停在旧配色上。
   */
  apply: (settings: AppSettings) => void
  setCoverAccent: (hex: string | null) => void
}

/** 皮肤里那几档 token 由 theme.css 给，这里只覆盖「用户自己改过」的那一项 */
function applyAccent(root: HTMLElement, accent: string, dark: boolean): void {
  if (!accent) {
    root.style.removeProperty('--color-accent')
    root.style.removeProperty('--color-accent-strong')
    root.style.removeProperty('--color-accent-soft')
    root.style.removeProperty('--on-accent')
    return
  }
  root.style.setProperty('--color-accent', accent)
  // 强一档：亮色主题往黑里压，暗色主题往白里提 —— 两边都保持「比主色更显眼」
  root.style.setProperty(
    '--color-accent-strong',
    dark ? `color-mix(in srgb, ${accent} 82%, #fff)` : `color-mix(in srgb, ${accent} 86%, #000)`
  )
  // 浅底：与 surface 混；深底同理 —— 用 14% 是因为它在两种底下都刚好「有颜色但不抢字」
  root.style.setProperty(
    '--color-accent-soft',
    `color-mix(in srgb, ${accent} 14%, var(--color-surface))`
  )
  root.style.setProperty('--on-accent', readableTextOn(accent))
}

/*
 * 自定义主题的底色 / 文字色覆盖与派生（applyAccent 的同构推广）。
 *
 * 种子只有两个（surface / ink，明亮暗黑各一份，空 = 跟随所选皮肤）；其余派生色
 * 用 color-mix 从「生效值」自动协调 —— 用户挑的两个色保证主基调，派生档保持层级关系：
 *   · surface-2 = 生效墨色  6% 混 生效底色   （次级底：略深于面板底）
 *   · stage     = 生效墨色  9% 混 生效底色   （舞台底：比次级底再深一档）
 *   · line      = 生效墨色 14% 混 生效底色   （边线：低对比，可读但不抢）
 *   · ink-2     = 生效墨色 62% 混 生效底色   （次级文字）
 *   · ink-3     = 生效墨色 38% 混 生效底色   （弱文字）
 *   · accent-soft = 生效主题色 14% 混 生效底色（applyAccent 已写，这里按新底色重算）
 * 「生效值」= 种子非空用种子，否则 var(--color-*) 引用皮肤值（**不能**写
 * `--x: var(--x)` —— CSS 自引用是循环引用，属性会整条失效）。
 * 只调其中一个种子时另一个仍指皮肤值，派生照样成立；两个都空则全部还原预设。
 * shadow / mask / sk-shine 三个氛围件不派生，保持预设值。
 */
function applySurfaceInk(root: HTMLElement, surfaceSeed: string, inkSeed: string): void {
  const KEYS = [
    '--color-surface',
    '--color-surface-2',
    '--color-stage',
    '--color-line',
    '--color-ink',
    '--color-ink-2',
    '--color-ink-3',
    '--color-accent-soft'
  ] as const
  if (!surfaceSeed && !inkSeed) {
    for (const key of KEYS) root.style.removeProperty(key)
    return
  }
  if (surfaceSeed) root.style.setProperty('--color-surface', surfaceSeed)
  if (inkSeed) root.style.setProperty('--color-ink', inkSeed)
  // 引用而不是自指：皮肤值从这里来（accent 已由 applyAccent 写好具体值或还原皮肤）
  const surface = surfaceSeed || 'var(--color-surface)'
  const ink = inkSeed || 'var(--color-ink)'
  root.style.setProperty('--color-surface-2', `color-mix(in srgb, ${ink} 6%, ${surface})`)
  root.style.setProperty('--color-stage', `color-mix(in srgb, ${ink} 9%, ${surface})`)
  root.style.setProperty('--color-line', `color-mix(in srgb, ${ink} 14%, ${surface})`)
  root.style.setProperty('--color-ink-2', `color-mix(in srgb, ${ink} 62%, ${surface})`)
  root.style.setProperty('--color-ink-3', `color-mix(in srgb, ${ink} 38%, ${surface})`)
  root.style.setProperty(
    '--color-accent-soft',
    `color-mix(in srgb, var(--color-accent) 14%, ${surface})`
  )
}

function applyToDocument(settings: AppSettings, coverAccent: string | null): void {
  const root = document.documentElement
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const dark = settings.theme === 'system' ? prefersDark : settings.theme === 'dark'

  root.dataset.theme = settings.skin
  root.dataset.mode = dark ? 'dark' : 'light'

  /*
   * 界面缩放：CSS zoom 整体放大 / 缩小（Chromium 布局级缩放，非 transform 视觉拉伸），
   * 布局、滚动条、字号一起走。1 = 原始大小，此时清掉 inline 保持 DOM 干净。
   */
  if (settings.uiScale === 1) root.style.removeProperty('zoom')
  else root.style.setProperty('zoom', String(settings.uiScale))

  /*
   * 主题色：跟随封面取色优先，否则用设置页「外观」里指定的颜色（空串 = 跟随皮肤）。
   *
   * ★ accent 的权威在 uiSettings（设置页状态源），主进程读盘时把顶层对齐过去
   *   （store.ts load）—— 旧 UI 遗留的非空值不会从顶层漏进来。
   * ★ applyAccent 把三个 accent token 写进 <html> 的 inline style：这正是「指定主题色 /
   *   封面取色」的预期行为（特异性压过皮肤 token）；空串走 remove 分支，还原成跟随皮肤。
   */
  const accent = settings.accentFromCover && coverAccent ? coverAccent : settings.accent
  applyAccent(root, accent, dark)

  // 自定义主题的底色 / 文字色：明亮 / 暗黑各取各的种子（见 applySurfaceInk 的派生关系）
  applySurfaceInk(
    root,
    dark ? settings.surfaceDark : settings.surfaceLight,
    dark ? settings.inkDark : settings.inkLight
  )

  /*
   * `--glass` 传的是**无单位数字**（0–100）而不是百分比：单位由样式表在使用处补
   * （模糊要 `* 0.28px`、color-mix 占比要 `* 0.7%`）。这里补上 `%` 会让那两条 calc 双双非法。
   */
  root.style.setProperty('--glass', String(settings.glassIntensity))

  /*
   * 两个**整窗**浓度：主窗一个、迷你窗一个 —— 它们喂给 body 的 opacity（styles/base.css），
   * 配合主进程那个透明窗口，整个客户端一起透出后面的桌面。
   * ★ 传 0–1 而不是百分比：直接作为 opacity 的值用。
   */
  root.style.setProperty('--window-opacity', String(settings.windowOpacity / 100))
  root.style.setProperty('--mini-window-opacity', String(settings.miniWindowOpacity / 100))

  /* 迷你窗两块面板各自的底色浓度（相对播放条那层底色，100 = 一致） */
  root.style.setProperty('--mini-lyrics-panel-opacity', `${settings.miniLyricsPanelOpacity}%`)
  root.style.setProperty('--mini-queue-panel-opacity', `${settings.miniQueuePanelOpacity}%`)

  /* 歌词区域自己那层底色：与上面两项互不相干，也不参与整窗浓度 */
  root.style.setProperty('--lyric-panel-opacity', `${settings.lyricPanelOpacity}%`)

  /*
   * 歌词文字：颜色与不透明度分开给。
   * ★ 不透明度传 0–1（不是 %），因为样式表里要拿它**乘**各档浓度 —— 百分比之间不能相乘。
   * ★ 颜色为空时回落到主题墨色：迷你窗的底浓度可以由用户拧低、会透出桌面，
   *   字色若带 alpha，那几档浓度乘下来会残留一点透明，看着像「文字跟着背景一起变淡」。
   */
  root.style.setProperty(
    '--lyric-fg',
    settings.lyricFontColor || (isMiniWindow() ? 'var(--color-ink)' : 'var(--color-ink)')
  )
  root.style.setProperty('--lyric-fg-alpha', String(settings.lyricFontOpacity / 100))
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  coverAccent: null,

  load: async () => {
    try {
      const settings = await window.songloft.settings.get()
      set({ settings, loaded: true })
      applyToDocument(settings, get().coverAccent)
    } catch (error) {
      /*
       * 读不到配置也要把界面先摆对（按内存里那份默认值），然后把错误抛回给调用方去记日志。
       * ★ 这条兜底不是可选的：`<html>` 上的 data-theme / data-mode 现在只有 applyToDocument
       *   一个写入者（App 里那两份重复的 effect 已撤），这里不兜就等于「读盘失败时暗色
       *   用户看到一帧亮色，而且再也不会被纠正」。
       */
      applyToDocument(get().settings, get().coverAccent)
      set({ loaded: true })
      throw error
    }
  },

  patch: async (patch) => {
    const settings = await window.songloft.settings.patch(patch)
    set({ settings })
    applyToDocument(settings, get().coverAccent)
  },

  reset: async () => {
    const settings = await window.songloft.settings.reset()
    set({ settings })
    applyToDocument(settings, get().coverAccent)
  },

  apply: (settings) => {
    set({ settings, loaded: true })
    applyToDocument(settings, get().coverAccent)
  },

  setCoverAccent: (hex) => {
    set({ coverAccent: hex })
    applyToDocument(get().settings, hex)
  }
}))

/** 系统主题变化时重新套用（theme = 'system' 才需要） */
export function watchSystemTheme(): () => void {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const listener = (): void => {
    const { settings, coverAccent } = useSettings.getState()
    if (settings.theme === 'system') applyToDocument(settings, coverAccent)
  }
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}
