import { useEffect, useState, type ReactNode } from 'react'

import { FullPlayer } from './components/FullPlayer'
import { PlayerBar } from './components/PlayerBar'
import { Sidebar } from './components/Sidebar'
import { SongMenuHost } from './components/SongMenu'
import { TitleBar } from './components/TitleBar'
import { Toasts } from './components/Toasts'
import { Icon } from './components/ui/Icon'
import { PageActiveProvider } from './hooks/usePageActive'
import { FavoritesPage } from './pages/FavoritesPage'
import { FoldersView } from './pages/FoldersView'
import { HomePage } from './pages/HomePage'
import { LibraryPage } from './pages/LibraryPage'
import { LocalFilesPage } from './pages/LocalFilesPage'
import { LoginPage } from './pages/LoginPage'
import { PlaylistDetailPage } from './pages/PlaylistDetailPage'
import { PlaylistsPage } from './pages/PlaylistsPage'
import { RadioPage } from './pages/RadioPage'
import { RecentPage } from './pages/RecentPage'
import { SearchPage } from './pages/SearchPage'
import { subscribeCastState, useDlna } from './state/dlna'
import { installMediaCommands } from './state/media-commands'
import { installMiniHost } from './state/mini-host'
import { useRenderCacheReconcile } from './state/render-cache'
import { installMetadataWatch } from './state/song-metadata'
import { useAuth } from './state/useAuth'
import { installMediaSessionHandlers, installNowPlayingSync, primeAudio } from './state/usePlayer'
import { installLocalFileIntake } from './state/useLocalFiles'
import { usePlaylists } from './state/usePlaylists'
import { useSettings, watchSystemTheme } from './state/useSettings'
import { routeFromPath, useUi } from './state/useUi'

/** 启动编排只跑一次：StrictMode 会挂上→卸下→再挂上，重跑会多建一个 ApiClient 与一次刷新 */
let booted = false

/** 页面槽的键：一个来源 / 一种看法各占一槽，换回来时筛选条件不会跟着丢 */
type SlotKey =
  | 'home'
  | 'library'
  | 'radio'
  | 'local'
  | 'folders'
  | 'playlists'
  | 'playlist'
  | 'favorites'
  | 'recent'
  | 'search'
  | 'settings'
  | 'login'

/** 页面槽：常驻（首次访问才挂、之后不卸），不活跃时只藏起来 */
function PageSlot({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <section className="page-slot" data-hidden={active ? 'false' : 'true'} aria-hidden={!active}>
      <PageActiveProvider value={active}>{children}</PageActiveProvider>
    </section>
  )
}

/** 扩展面（阶段六接入真正的框架；先保留路由与侧栏骨架） */
function ExtensionSurface() {
  return (
    <div className="flex h-full min-h-0">
      <aside className="bg-surface-2 border-line border-r flex w-[62px] flex-none flex-col items-center gap-2 px-2 py-3">
        <div className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent">
          <Icon name="i-puzzle" className="h-[15px] w-[15px]" />
        </div>
        <div className="bg-line h-[1px] w-6" />
        <div className="text-[9px] leading-[1.5] text-ink-3">暂无已启用扩展</div>
      </aside>
      <div className="flex flex-1 items-center justify-center">
        <div className="flex flex-col items-center gap-2 text-ink-3">
          <Icon name="i-puzzle" className="h-7 w-7" />
          <div className="text-[11px]">正在接入扩展框架…</div>
        </div>
      </div>
    </div>
  )
}

/** 设置页在阶段七接上；这一版先把分区目录立出来，点一下能看清有哪些分区 */
function SettingsPlaceholder({ section }: { section: string }) {
  return (
    <div className="flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <div className="text-[16px] font-bold tracking-[.2px] text-ink">设置</div>
      <div className="text-[10.5px] text-ink-3">
        外观 / 播放 / 曲库 / 缓存 / 网络 / 数据 / 账号 / 快捷键 / 关于
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[10px] border border-solid border-line text-ink-3">
        <Icon name="i-gear" className="h-6 w-6" />
        <div className="text-[11px]">正在接入设置项（当前分区：{section}）…</div>
      </div>
    </div>
  )
}

/**
 * 主窗口根。
 *
 * 结构固定为三层：标题栏 / 「两个内容面」/ 播放条（播放条在原生面里）。
 * 原生面里的每个页面各占一个**常驻页面槽**（只换可见性，不卸载），
 * 于是切页时筛选条件、滚动位置、已加载的列表都还是离开时的样子。
 *
 * ★ 页面组件不许自己读路由：常驻之后，不活跃的那份实例读到的已经属于别人了。
 *   参数一律由页面槽经 props 传进去（见下面的 slots 表）。
 */
export function App() {
  const [query, setQuery] = useState('')
  const route = useUi((state) => state.nativeRoute)
  const surface = useUi((state) => state.surface)
  const navigate = useUi((state) => state.navigate)
  const fullPlayer = useUi((state) => state.fullPlayer)
  const setFullPlayer = useUi((state) => state.setFullPlayer)
  const authStatus = useAuth((state) => state.status)
  const loadPlaylists = usePlaylists((state) => state.load)

  // 版本协调：后端版本 / 插件列表签名变了就请主进程清掉对应会话缓存
  useRenderCacheReconcile()

  /*
   * 启动顺序：设置 → 会话 → 预载。
   *
   * ★ 设置必须在前：皮肤 / 明暗要在第一帧就落到 <html> 上，晚一帧会看见旧配色闪一下；
   *   会话 bootstrap 又要读 settings.activeServerUrl，顺序反过来就得多一次重试。
   * ★ 只有这一处用一次性守卫：它做的是一件事，不是订阅。订阅（下面那几条）不能这么写 ——
   *   StrictMode 卸下时会退订，守卫会让第二次挂载直接 return，订阅从此再也装不回来。
   */
  useEffect(() => {
    if (booted) return
    booted = true
    void useSettings
      .getState()
      .load()
      .then(() => useAuth.getState().bootstrap())
      .then(() => {
        // 播放要读设置（音量 / 播放模式），必须在设置到位之后再起
        primeAudio()
        void useDlna.getState().sync()
        if (useAuth.getState().status === 'authenticated') void loadPlaylists({ silent: true })
      })
  }, [loadPlaylists])

  /*
   * 播放与系统之间的接线。
   *
   * ★ 这一组**不能**放进上面那个一次性守卫：StrictMode 会挂上→卸下→再挂上，
   *   守卫会让第二次挂载直接 return，订阅被卸掉之后再也没装回来。
   * ★ installMiniHost / installLocalFileIntake 自己会在装上时主动问一句
   *   「迷你窗现在开着没有 / 有没有排队的本地文件」，所以重装是安全的。
   */
  useEffect(() => {
    const disposers = [
      installMiniHost(),
      installLocalFileIntake(),
      subscribeCastState(),
      installMetadataWatch(),
      installMediaSessionHandlers(),
      installNowPlayingSync(),
      installMediaCommands({
        toggleLyrics: () => useUi.getState().togglePanel('now-playing')
      })
    ]
    return () => {
      for (const dispose of disposers) dispose()
    }
  }, [])

  useEffect(() => {
    const offTheme = watchSystemTheme()
    // 另一个窗口改了设置（换皮肤 / 拧不透明度）：收下并重新套到根节点
    const offSettings = window.songloft.on.settingsChanged((next) =>
      useSettings.getState().apply(next)
    )
    // 主进程菜单发来的导航（应用菜单里的「设置」「曲库」）
    const offNavigate = window.songloft.on.navigate((path) => {
      const target = routeFromPath(path)
      if (target) useUi.getState().navigate(target)
    })
    // 迷你窗开合：主进程是那个窗口的唯一主人，渲染层只能听它的回声
    const offMini = window.songloft.mini.onOpen((open) => useUi.getState().setMiniOpen(open))
    void window.songloft.mini.isOpen().then((open) => useUi.getState().setMiniOpen(open))
    return () => {
      offTheme()
      offSettings()
      offNavigate()
      offMini()
    }
  }, [])

  // 有会话之后歌单才有意义：登录成功那一刻补一次（侧栏要立刻有内容）
  useEffect(() => {
    if (authStatus === 'authenticated') void loadPlaylists({ silent: true })
  }, [authStatus, loadPlaylists])

  // 最大化 / 全屏时把窗口阴影那圈边距收掉（否则四周会露出桌面）
  useEffect(() => {
    let alive = true
    const apply = (maximized: boolean, fullscreen: boolean) => {
      document.documentElement.dataset.maximized = String(maximized)
      document.documentElement.dataset.fullscreen = String(fullscreen)
    }
    void window.songloft.window.getState().then((state) => {
      if (alive) apply(state.maximized, state.fullscreen)
    })
    const off = window.songloft.on.windowState((state) => apply(state.maximized, state.fullscreen))
    return () => {
      alive = false
      off()
    }
  }, [])

  // Esc 收起满窗播放（与标题栏那颗收起钮同一条出口）
  useEffect(() => {
    if (!fullPlayer) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullPlayer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullPlayer, setFullPlayer])

  const slots: { key: SlotKey; node: ReactNode }[] = [
    { key: 'home', node: <HomePage /> },
    { key: 'library', node: <LibraryPage /> },
    { key: 'radio', node: <RadioPage /> },
    { key: 'local', node: <LocalFilesPage /> },
    { key: 'folders', node: <FoldersView path={route.name === 'folders' ? route.path : ''} /> },
    { key: 'playlists', node: <PlaylistsPage /> },
    { key: 'playlist', node: <PlaylistDetailPage id={route.name === 'playlist' ? route.id : 0} /> },
    { key: 'favorites', node: <FavoritesPage /> },
    { key: 'recent', node: <RecentPage /> },
    { key: 'search', node: <SearchPage keyword={route.name === 'search' ? route.keyword : ''} /> },
    {
      key: 'settings',
      node: (
        <SettingsPlaceholder section={route.name === 'settings' ? route.section : 'appearance'} />
      )
    },
    { key: 'login', node: <LoginPage /> }
  ]

  return (
    <>
      <div className="win" data-auth={authStatus} data-fullplayer={fullPlayer}>
        <TitleBar
          query={query}
          onQuery={setQuery}
          onSearch={(value) => {
            const keyword = value.trim()
            if (keyword) navigate({ name: 'search', keyword })
          }}
        />

        <div className="surface-host">
          <div className="surface" data-hidden={surface !== 'native'}>
            <div className="shell-body">
              <Sidebar />
              <main className="main-scroll">
                <div className="page-host">
                  {slots.map((slot) => (
                    <PageSlot key={slot.key} active={route.name === slot.key}>
                      {slot.node}
                    </PageSlot>
                  ))}
                </div>
              </main>
            </div>
            <PlayerBar />
            {fullPlayer ? <FullPlayer /> : null}
          </div>

          <div className="surface" data-hidden={surface !== 'extensions'}>
            <ExtensionSurface />
          </div>
        </div>
      </div>
      <Toasts />
      <SongMenuHost />
    </>
  )
}
