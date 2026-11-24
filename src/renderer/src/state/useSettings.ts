/**
 * 桌面端偏好设置。
 *
 * 落在主进程的 config.json（经 preload 白名单读写），同时把「影响外观的几项」落到
 * <html> 的属性与 CSS 变量上：
 *
 *   · `data-theme` = 皮肤（六套 token，见 styles/theme.css）
 *   · `data-mode`  = 明暗（theme=system 时按系统偏好解析后写入）
 *   · `data-density` = 界面密度
 *   · 强调色 / 两个整窗不透明度 / 玻璃强度 / 歌词字色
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
  /** 当前由封面推导出的强调色（null = 用设置里的固定色 / 皮肤色） */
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

function applyToDocument(settings: AppSettings, coverAccent: string | null): void {
  const root = document.documentElement
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const dark = settings.theme === 'system' ? prefersDark : settings.theme === 'dark'

  root.dataset.theme = settings.skin
  root.dataset.mode = dark ? 'dark' : 'light'
  root.dataset.density = settings.density

  /*
   * 强调色只信「跟随封面取色」这一条活链。
   *
   * settings.accent 是旧 UI「自定义强调色」的遗留字段：新界面（皮肤面板只有六套配色 +
   * 明暗）没有这个入口，老配置里却可能残留非空值。它一旦参与，applyAccent 会把三个
   * accent token 写进 <html> 的 inline style —— 特异性压过 theme.css 里所有
   * [data-theme] 的皮肤定义，症状是切皮肤后图标 / tag / 播放条 / 组件激活色全部
   * 停在旧强调色上，只有背景与文字跟得动。传空串让 applyAccent 走 remove 分支，
   * 启动即清掉残留的 inline。
   */
  const accent = settings.accentFromCover && coverAccent ? coverAccent : ''
  applyAccent(root, accent, dark)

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
    const settings = await window.songloft.settings.get()
    set({ settings, loaded: true })
    applyToDocument(settings, get().coverAccent)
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
