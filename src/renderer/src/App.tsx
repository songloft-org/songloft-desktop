import { useEffect, useState, type ReactNode } from 'react'

import { FullPlayer } from './components/FullPlayer'
import { PlayerBar } from './components/PlayerBar'
import { Sidebar } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { Toasts } from './components/Toasts'
import { Icon } from './components/ui/Icon'
import { PageActiveProvider } from './hooks/usePageActive'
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
import { routeFromPath, useUi, type NativeRoute } from './state/useUi'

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

function slotOf(route: NativeRoute): SlotKey {
  return route.name
}

/** 阶段三的占位页：每个槽先有自己的标题与空态，阶段五逐页替换成真实实现 */
function StubPage({ title, subtitle, hint }: { title: string; subtitle: string; hint: string }) {
  return (
    <div className="content flex h-full flex-col gap-3.5 px-6.5 pb-[6px] pt-4">
      <div className="vhead items-end flex flex-none gap-4 justify-between">
        <div className="min-w-0">
          <div className="vh-title text-ink text-[16px] font-bold tracking-[.2px]">{title}</div>
          <div className="vh-sub text-ink-3 text-[10.5px] mt-[3px]">{subtitle}</div>
        </div>
      </div>
      <div className="items-center border-line border-solid border rounded-[10px] flex flex-1 flex-col gap-2 justify-center text-ink-3">
        <Icon name="i-sparkles" className="h-6 w-6" />
        <div className="text-[11px]">{hint}</div>
      </div>
    </div>
  )
}

/** 页面槽：常驻（首次访问才挂、之后不卸），不活跃时只藏起来 */
function PageSlot({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <section className="page-slot" data-hidden={active ? 'false' : 'true'} aria-hidden={!active}>
      <PageActiveProvider value={active}>{children}</PageActiveProvider>
    </section>
  )
}

/** 扩展面（阶段七接入真正的框架；先保留路由与侧栏骨架） */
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

export function App() {
  const [query, setQuery] = useState('')
  const route = useUi((state) => state.nativeRoute)
  const surface = useUi((state) => state.surface)
  const navigate = useUi((state) => state.navigate)
  const authStatus = useAuth((state) => state.status)
  const loadPlaylists = usePlaylists((state) => state.load)
  const fullPlayer = useUi((state) => state.fullPlayer)
  const setFullPlayer = useUi((state) => state.setFullPlayer)

  // 版本协调：后端版本 / 插件列表签名变了就请主进程清掉对应会话缓存
  useRenderCacheReconcile()

  /*
   * 启动顺序：设置 → 会话 → 预载。
   *
   * ★ 设置必须在前：皮肤 / 明暗要在第一帧就落到 <html> 上，晚一帧会看见旧配色闪一下；
   *   会话 bootstrap 又要读 settings.activeServerUrl，顺序反过来就得多一次重试。
   * ★ 只有这一处用一次性守卫：它做的是一件事，不是订阅。订阅（下面那三条）不能这么写 ——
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

  // Esc 收起满窗播放（与标题栏那颗收起钮同一条出口）
  useEffect(() => {
    if (!fullPlayer) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullPlayer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullPlayer, setFullPlayer])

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

  const activeSlot = slotOf(route)

  const slots: { key: SlotKey; node: ReactNode }[] = [
    {
      key: 'home',
      node: (
        <StubPage title="首页" subtitle="最近在听、常听歌手与最近加入" hint="正在接入曲库数据…" />
      )
    },
    {
      key: 'library',
      node: <StubPage title="曲库" subtitle="服务器曲库 · 按标签浏览" hint="正在接入分页与筛选…" />
    },
    {
      key: 'radio',
      node: <StubPage title="电台" subtitle="直播流与视频电台" hint="正在接入电台列表…" />
    },
    {
      key: 'local',
      node: (
        <StubPage
          title="本地文件"
          subtitle="本机磁盘上的音频，不需要登录"
          hint="正在接入本地文件…"
        />
      )
    },
    {
      key: 'folders',
      node: <StubPage title="文件夹" subtitle="按目录浏览" hint="正在接入目录树…" />
    },
    {
      key: 'playlists',
      node: <StubPage title="歌单" subtitle="全部歌单与收藏" hint="正在接入歌单列表…" />
    },
    {
      key: 'playlist',
      node: (
        <StubPage
          title="歌单详情"
          subtitle={route.name === 'playlist' ? `歌单 #${route.id}` : ''}
          hint="正在接入歌单内容…"
        />
      )
    },
    {
      key: 'favorites',
      node: <StubPage title="我的收藏" subtitle="我喜欢的音乐" hint="正在接入收藏…" />
    },
    {
      key: 'recent',
      node: <StubPage title="最近播放" subtitle="本机记录，最多 200 首" hint="正在接入播放记录…" />
    },
    {
      key: 'search',
      node: (
        <StubPage
          title="搜索"
          subtitle={route.name === 'search' ? `关键词：${route.keyword}` : ''}
          hint="正在接入搜索接口…"
        />
      )
    },
    {
      key: 'settings',
      node: (
        <StubPage
          title="设置"
          subtitle="外观 / 播放 / 曲库 / 缓存 / 网络 / 关于"
          hint="正在接入设置项…"
        />
      )
    },
    {
      key: 'login',
      node: <StubPage title="连接服务器" subtitle="地址 · 账号 · 探测" hint="正在接入登录页…" />
    }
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
                    <PageSlot key={slot.key} active={activeSlot === slot.key}>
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
    </>
  )
}
