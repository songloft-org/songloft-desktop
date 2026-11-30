/**
 * 界面路由与浮层状态。
 *
 * 没有引 react-router：路由只有十来条，一个受 discriminated union 约束的 `Route`
 * 比字符串路径更难写错（拼错的路由在编译期就挂，而不是运行时白屏）。
 *
 * ★ **两面各有各的路由**（`nativeRoute` / `extensionRoute`），不是共用一份。
 *   标题栏以下有两种形态：原生面（侧栏 + 内容区 + 播放条）与扩展面（扩展框架）。
 *   两边来回切时，每一面都该还是离开时的样子 —— 共用一份路由必然二选一。
 * ★ 页面槽常驻（见 base.css 的 .page-slot）：路由只决定「显示哪一槽」，
 *   不卸载页面，所以筛选条件与滚动位置都留在原地。
 */
import { create } from 'zustand'

import { initialWindowFormFromSearch } from '@/lib/window-form'

/** 设置分区：与原型 SettingsPanel 的 NAV 一一对应（常规 / 播放 / 音乐库 / 缓存 / 网络 / 快捷键 / 关于） */
export type SettingsSection =
  'general' | 'play' | 'library' | 'cache' | 'network' | 'shortcuts' | 'about'

/** 标题栏以下那一整块显示哪一面 */
export type Surface = 'native' | 'extensions'

/** 扩展框架右侧内容面的固定内容：管理 / 商店（商店是管理下面的一层） */
export type ExtensionPane = 'store' | 'manage'

export type ExtensionRoute =
  | { name: 'extensions'; pane: ExtensionPane }
  /** 某个扩展那一页：框架不变，右侧内容面换成 webview */
  | { name: 'plugin'; entryPath: string }

/**
 * 原生面（侧栏 + 内容区 + 播放条）的路由。
 *
 * ★ 只保留原型里真实存在的页面。登录、搜索结果、本机磁盘文件这三页原型没有
 *   （登录只是设置里的一行状态、搜索只有顶栏那颗输入框、本地是曲库的一个筛选档），
 *   按「严格 1:1」的要求暂不实现 —— 别在这里顺手补回去。
 */
export type NativeRoute =
  | { name: 'home' }
  | { name: 'library' }
  /** 电台：曲库页的第一层来源之一，单占一条路由（换回来时筛选条件不会丢） */
  | { name: 'radio' }
  | { name: 'favorites' }
  | { name: 'recent' }
  | { name: 'playlists' }
  | { name: 'playlist'; id: number }
  | { name: 'folders'; path: string }
  | { name: 'settings'; section: SettingsSection }

export type Route = NativeRoute | ExtensionRoute

export function isExtensionRoute(route: Route): route is ExtensionRoute {
  return route.name === 'extensions' || route.name === 'plugin'
}

export type PanelTab = 'now-playing' | 'queue'

interface UiState {
  surface: Surface
  /** 原生面停在哪儿（切去扩展面时不动它） */
  nativeRoute: NativeRoute
  /** 扩展面停在哪儿（含「上次在看哪个扩展」） */
  extensionRoute: ExtensionRoute
  /** 只记原生面的足迹：后退是「上一页」，不该退回扩展面里去 */
  history: NativeRoute[]
  /** 右侧抽屉是否展开 */
  panelOpen: boolean
  panelTab: PanelTab
  paletteOpen: boolean
  /** 迷你窗开着没有 —— 只是主进程那一份的回声（窗口是主进程开的） */
  miniOpen: boolean
  /**
   * 主窗口形态：完整界面 / 迷你条。
   *
   * ★ 同一个 BrowserWindow：切形态只改窗口尺寸与渲染哪一块，不重载页面。
   *   双击文件启动那一趟带 `?form=mini`，首帧就直接是迷你形态。
   */
  windowForm: 'main' | 'mini'
  /**
   * 满窗播放：底栏封面点出来的那一层。
   *
   * ★ 刻意**不是** surface 的第三种形态：它只是原生面上的一个浮层，
   *   切去扩展面时跟着一起被藏，切回来原样还在。
   * ★ 也不进 nativeRoute：路由是「去哪一页」，这个是「换个姿势看播放器」，
   *   混进历史会让后退退回到「收起满窗播放」这种中间态。
   */
  fullPlayer: boolean
  /** 「加入歌单」对话框的待加入歌曲 id；null = 关闭 */
  addToPlaylistTarget: number[] | null

  navigate: (route: Route) => void
  /** 直接把原生面钉在某一页：不进历史、不切面（只给启动时决定默认落点用） */
  setNativeRoute: (route: NativeRoute) => void
  /** 只换面，两份路由都不动（标题栏两个入口的主点击用它） */
  showSurface: (surface: Surface) => void
  back: () => void
  setPanelOpen: (open: boolean) => void
  togglePanel: (tab?: PanelTab) => void
  setPanelTab: (tab: PanelTab) => void
  setPaletteOpen: (open: boolean) => void
  setFullPlayer: (open: boolean) => void
  setMiniOpen: (open: boolean) => void
  setWindowForm: (form: 'main' | 'mini') => void
  setAddToPlaylistTarget: (songIds: number[] | null) => void
}

const MAX_HISTORY = 40

const sameRoute = (a: Route, b: Route): boolean => JSON.stringify(a) === JSON.stringify(b)

export const useUi = create<UiState>((set, get) => ({
  surface: 'native',
  nativeRoute: { name: 'home' },
  // 初始落在插件管理：商店是它下面的一层，进框架先看到「装了什么、怎么管」
  extensionRoute: { name: 'extensions', pane: 'manage' },
  history: [],
  panelOpen: false,
  panelTab: 'now-playing',
  paletteOpen: false,
  miniOpen: false,
  windowForm: initialWindowFormFromSearch(
    typeof window === 'undefined' ? '' : window.location.search
  ),
  fullPlayer: false,
  addToPlaylistTarget: null,

  navigate: (route) => {
    const state = get()

    if (isExtensionRoute(route)) {
      if (state.surface === 'extensions' && sameRoute(state.extensionRoute, route)) return
      set({ surface: 'extensions', extensionRoute: route })
      return
    }

    const unchanged = sameRoute(state.nativeRoute, route)
    if (state.surface === 'native' && unchanged) return
    set({
      surface: 'native',
      nativeRoute: route,
      /*
       * 从扩展面点回原生页**不算新的一步**：后退该退回原生态自己的上一页，
       * 而不是被来回切换的两面塞满历史。
       */
      history:
        state.surface === 'native' && !unchanged
          ? [state.nativeRoute, ...state.history].slice(0, MAX_HISTORY)
          : state.history
    })
  },

  setNativeRoute: (nativeRoute) => set({ nativeRoute }),

  showSurface: (surface) => {
    if (get().surface === surface) return
    set({ surface })
  },

  back: () => {
    const [prev, ...rest] = get().history
    if (!prev) return
    set({ surface: 'native', nativeRoute: prev, history: rest })
  },

  setPanelOpen: (open) => set({ panelOpen: open }),

  togglePanel: (tab) =>
    set((state) => {
      if (tab && state.panelOpen && state.panelTab === tab) return { panelOpen: false }
      return { panelOpen: true, panelTab: tab ?? state.panelTab }
    }),

  setPanelTab: (tab) => set({ panelTab: tab, panelOpen: true }),
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  setFullPlayer: (open) => set({ fullPlayer: open }),
  setMiniOpen: (miniOpen) => set({ miniOpen }),
  setWindowForm: (windowForm) => {
    set({ windowForm })
    void window.songloft.window.setForm(windowForm)
  },
  setAddToPlaylistTarget: (songIds) => set({ addToPlaylistTarget: songIds })
}))

const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  'general',
  'play',
  'library',
  'cache',
  'network',
  'shortcuts',
  'about'
] as const

/** 把主进程菜单发来的路径映射成原生面路由（只会是这几条） */
export function routeFromPath(path: string): NativeRoute | null {
  if (path === '/settings' || path.startsWith('/settings/')) {
    const section = path.split('/')[2]
    return {
      name: 'settings',
      section: SETTINGS_SECTIONS.includes(section as SettingsSection)
        ? (section as SettingsSection)
        : 'general'
    }
  }
  if (path === '/home') return { name: 'home' }
  if (path === '/library') return { name: 'library' }
  return null
}
