/**
 * 路由 ↔ 界面元素的换算。
 *
 * 纯函数、可单测。三张映射都在这里，因为它们是同一条事实的三种写法：
 *   · **页面槽**：一个 `.page-keep` 容器装哪些路由（曲库四种内容共用一槽）；
 *   · **侧栏高亮**：路由对应哪一颗侧栏钮（library / folders / radio / local 都亮「曲库」）；
 *   · **落盘恢复**：`AppSettings.lastPane` 只认五个值（见 shared/ipc.ts 的 RESTORABLE_PANES）。
 *
 * ★ 页面槽按「族」合并而不是一条路由一槽：曲库四种内容共用一个 LibraryPane 实例，
 *   它的筛选 / 排序 / 已加载分页在来源之间共享 —— 分四槽会让四份实例各拉一遍数据。
 */
import type { RestorablePane } from '@shared/ipc'

import type { PaneId } from './data'
import type { NativeRoute } from '@/state/useUi'

/** 原生面的页面槽（DOM 里一个 `.page-keep` 一份） */
export type SlotName =
  | 'home'
  | 'library'
  | 'favorites'
  | 'recent'
  | 'search'
  | 'playlists'
  | 'artist'
  | 'album'
  | 'settings'

/** 槽的固定顺序（只为让 DOM 次序稳定，与可见性无关） */
export const SLOT_ORDER: readonly SlotName[] = [
  'home',
  'library',
  'favorites',
  'recent',
  'search',
  'playlists',
  'artist',
  'album',
  'settings'
] as const

/** 这一条路由落在哪个页面槽 */
export function slotOf(route: NativeRoute): SlotName {
  switch (route.name) {
    case 'home':
      return 'home'
    case 'library':
    case 'folders':
    case 'radio':
    case 'local':
      return 'library'
    case 'favorites':
      return 'favorites'
    case 'recent':
      return 'recent'
    case 'search':
      return 'search'
    case 'playlists':
    case 'playlist':
      return 'playlists'
    case 'artist':
      return 'artist'
    case 'album':
      return 'album'
    case 'settings':
      return 'settings'
  }
}

/** 当前路由该点亮侧栏的哪一颗钮（侧栏只有五颗 + 设置 / 搜索两个非侧栏页；实体页归曲库） */
export function navIdOf(route: NativeRoute): PaneId {
  switch (route.name) {
    case 'home':
      return 'home'
    case 'library':
    case 'folders':
    case 'radio':
    case 'local':
      return 'library'
    case 'favorites':
      return 'liked'
    case 'recent':
      return 'recent'
    case 'search':
      return 'search'
    case 'playlists':
    case 'playlist':
      return 'playlists'
    case 'artist':
    case 'album':
      /* 实体页是从曲库/收藏/歌单点进来的「一层」，侧栏仍停在曲库 —— 没有独立的入口钮 */
      return 'library'
    case 'settings':
      return 'settings'
  }
}

/** 侧栏 / 首页区头给出的 PaneId → 路由（「曲库」由调用方按登录态决定落哪一份内容） */
export function routeOfNav(id: PaneId): NativeRoute {
  switch (id) {
    case 'home':
      return { name: 'home' }
    case 'library':
      return { name: 'library' }
    case 'liked':
      return { name: 'favorites' }
    case 'recent':
      return { name: 'recent' }
    case 'playlists':
      return { name: 'playlists' }
    case 'search':
      return { name: 'search' }
    case 'settings':
      return { name: 'settings' }
  }
}

/**
 * 这一条路由该落成哪个 `lastPane`；null = 不记（设置 / 搜索这类过路页）。
 *
 * ★ 曲库四种内容都记成 `'library'`：落盘格式只有五个值（主进程读盘要能校验），
 *   恢复时再按登录态决定落服务器还是本地。
 */
export function restorableOf(route: NativeRoute): RestorablePane | null {
  switch (route.name) {
    case 'home':
      return 'home'
    case 'library':
    case 'folders':
    case 'radio':
    case 'local':
      return 'library'
    case 'favorites':
      return 'liked'
    case 'recent':
      return 'recent'
    case 'playlists':
    case 'playlist':
      return 'playlists'
    case 'artist':
    case 'album':
    case 'settings':
    case 'search':
      return null
  }
}

/** 启动恢复：`lastPane` → 路由（免登录时服务器页一律落到本地那一份） */
export function routeOfRestorable(pane: RestorablePane, authed: boolean): NativeRoute {
  switch (pane) {
    case 'home':
      return authed ? { name: 'home' } : { name: 'local' }
    case 'library':
      return authed ? { name: 'library' } : { name: 'local' }
    case 'playlists':
      return { name: 'playlists' }
    case 'liked':
      return { name: 'favorites' }
    case 'recent':
      return { name: 'recent' }
  }
}

/**
 * 免登录时这些页面读不了任何数据（`requireClient()` 同步抛），必须让开。
 *
 * `recent` / `settings` / `artist` / `album` 例外：最近播放有一份本机记录、设置全是本地偏好；
 * 歌手页与专辑页在免登录时读 `useLocalFiles.songs`（右键菜单只对「本机有值」的歌开放）。
 */
const GUEST_BLOCKED: ReadonlySet<NativeRoute['name']> = new Set([
  'home',
  'library',
  'folders',
  'radio',
  'playlists',
  'playlist',
  'favorites',
  'search'
])

/**
 * 启动时“恢复上次停留页”的裁决。
 *
 * 返回 `undefined` = 会话/设置尚未就绪，**调用方不得先挂载默认首页**：否则恢复到曲库时，
 * 首页仍会先发出一整套请求，再被藏进页面槽。`null` = 无需恢复（用户选择打开首页，
 * 或没有可恢复的页面）；此时保留现有路由与免登录守卫的结果。
 */
export function startupRestoreRoute(input: {
  ready: boolean
  startup: number | undefined
  lastPane: RestorablePane | null | undefined
  authed: boolean
}): NativeRoute | null | undefined {
  const { ready, startup, lastPane, authed } = input
  if (!ready) return undefined
  // 与设置页约定一致：1 = 打开首页；其它值（含旧配置缺省）= 恢复上次页面。
  if (startup === 1 || !lastPane) return null
  return routeOfRestorable(lastPane, authed)
}

/** 免登录时该落到哪一页；返回 null 表示当前页可以留 */
export function guestFallback(route: NativeRoute, authed: boolean): NativeRoute | null {
  if (authed) return null
  return GUEST_BLOCKED.has(route.name) ? { name: 'local' } : null
}
