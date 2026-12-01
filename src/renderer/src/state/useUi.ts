/**
 * 界面路由与浮层状态。
 *
 * 没有引 react-router：路由只有十来条，一个受 discriminated union 约束的 `Route`
 * 比字符串路径更难写错（拼错的路由在编译期就挂，而不是运行时白屏）。
 *
 * ★ **两面各有各的路由**（`nativeRoute` / `extensionRoute`），不是共用一份。
 *   标题栏以下有两种形态：原生面（侧栏 + 内容区 + 播放条）与扩展面（扩展框架）。
 *   两边来回切时，每一面都该还是离开时的样子 —— 共用一份路由必然二选一。
 * ★ 页面槽常驻（见 base.css 的 `.page-keep`）：路由只决定「显示哪一槽」，
 *   不卸载页面，所以筛选条件与滚动位置都留在原地。
 * ★ 曲库的四种内容（服务器曲库 / 服务器文件夹 / 电台 / 本机文件）是**四条路由**：
 *   来源切换、文件夹逐级进入都要能被 Alt+← 逐步退回，也要能进历史。
 */
import { create } from 'zustand'

import { initialWindowFormFromSearch } from '@/lib/window-form'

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
 * ★ 只保留界面上真实存在的页面。设置分区是滚动锚点而不是独立页面，所以只到 `settings`
 *   这一层；搜索关键词在 `useSearch` 里（输入草稿与已提交关键词分开两份）。
 * ★ `folders` 的 `path` 是服务器的绝对目录（`''` = 根）。每一级目录都是一条路由，
 *   Alt+← 因此天生能逐级退回，不需要页面自己记路径栈。
 * ★ `artist` / `album` 是歌曲右键菜单「查看歌手 / 查看专辑」的落点，**不再是曲库的
 *   分面视图**。`local: true` 表示数据取自本机文件（免登录，或登录用户在本地档里点的），
 *   不带它则查服务器曲库。专辑名可能跨歌手重名，所以 album 路由带上 artist 一起过滤。
 */
export type NativeRoute =
  | { name: 'home' }
  | { name: 'library' }
  | { name: 'folders'; path: string }
  | { name: 'radio' }
  | { name: 'local' }
  | { name: 'favorites' }
  | { name: 'recent' }
  | { name: 'search' }
  | { name: 'playlists' }
  | { name: 'playlist'; id: number }
  | { name: 'artist'; artist: string; local?: boolean }
  | { name: 'album'; album: string; artist?: string; local?: boolean }
  | { name: 'settings' }

/** 曲库那一页的四种内容（共用 `MusicPanes.tsx` 的 LibraryPane） */
export type LibraryRoute = Extract<NativeRoute, { name: 'library' | 'folders' | 'radio' | 'local' }>
/** 歌单网格与详情（共用 PlaylistsPane） */
export type PlaylistRoute = Extract<NativeRoute, { name: 'playlists' | 'playlist' }>
/** 歌手页与专辑页（共用 EntityPageParts 的头部/横带与 useEntitySongs 数据源） */
export type EntityRoute = Extract<NativeRoute, { name: 'artist' | 'album' }>

/** 跳转目标的并集：写进哪一份由它的 `name` 决定（见 navigate） */
export type Route = NativeRoute | ExtensionRoute

export function isExtensionRoute(route: Route): route is ExtensionRoute {
  return route.name === 'extensions' || route.name === 'plugin'
}

export function isLibraryRoute(route: NativeRoute): route is LibraryRoute {
  return (
    route.name === 'library' ||
    route.name === 'folders' ||
    route.name === 'radio' ||
    route.name === 'local'
  )
}

export function isPlaylistRoute(route: NativeRoute): route is PlaylistRoute {
  return route.name === 'playlists' || route.name === 'playlist'
}

export function isEntityRoute(route: NativeRoute): route is EntityRoute {
  return route.name === 'artist' || route.name === 'album'
}

interface UiState {
  surface: Surface
  /** 原生面停在哪儿（切去扩展面时不动它） */
  nativeRoute: NativeRoute
  /** 扩展面停在哪儿（含「上次在看哪个扩展」） */
  extensionRoute: ExtensionRoute
  /** 只记原生面的足迹：后退是「上一页」，不该退回扩展面里去 */
  history: NativeRoute[]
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

  navigate: (route: Route) => void
  /** 直接把原生面钉在某一页：不进历史、不切面（只给启动落点与登录态兜底用） */
  setNativeRoute: (route: NativeRoute) => void
  /** 只换面，两份路由都不动（标题栏两个入口的主点击用它） */
  showSurface: (surface: Surface) => void
  /**
   * Alt+← 的后退。
   *
   * ★ 在扩展面时**先切回原生面**，不消费历史：切面本身是一步，退回去还该停在
   *   原生面原来那一页（用户要的是「回到刚才那个工作台」）。
   * ★ 历史空就什么都不做。
   */
  back: () => void
  setFullPlayer: (open: boolean) => void
  setWindowForm: (form: 'main' | 'mini') => void
}

const MAX_HISTORY = 40

const sameRoute = (a: Route, b: Route): boolean => JSON.stringify(a) === JSON.stringify(b)

export const useUi = create<UiState>((set, get) => ({
  surface: 'native',
  nativeRoute: { name: 'home' },
  // 初始落在插件管理：商店是它下面的一层，进框架先看到「装了什么、怎么管」
  extensionRoute: { name: 'extensions', pane: 'manage' },
  history: [],
  windowForm: initialWindowFormFromSearch(
    typeof window === 'undefined' ? '' : window.location.search
  ),
  fullPlayer: false,

  navigate: (route) => {
    const state = get()

    if (isExtensionRoute(route)) {
      // 同一条路由重复点（比如连点侧栏的「插件管理」）不该白跑一趟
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
       * 从扩展面点回原生页**不算新的一步**：后退该退回原生面自己的上一页，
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
    const state = get()
    if (state.surface === 'extensions') {
      set({ surface: 'native' })
      return
    }
    const [prev, ...rest] = state.history
    if (!prev) return
    set({ surface: 'native', nativeRoute: prev, history: rest })
  },

  setFullPlayer: (open) => set({ fullPlayer: open }),
  setWindowForm: (windowForm) => {
    set({ windowForm })
    void window.songloft.window.setForm(windowForm)
  }
}))

/**
 * 把主进程菜单发来的路径映射成原生面路由（目前菜单只发 `/settings`）。
 *
 * 设置分区是滚动锚点、不是独立页面，所以 `/settings/xxx` 一律落到 `settings`。
 */
export function routeFromPath(path: string): NativeRoute | null {
  if (path === '/settings' || path.startsWith('/settings/')) return { name: 'settings' }
  if (path === '/home') return { name: 'home' }
  if (path === '/library') return { name: 'library' }
  return null
}
