import { useEffect, useState, type ReactNode } from 'react'

import { PlayerBar } from './components/PlayerBar'
import { Sidebar, type NativeRoute, type NavId } from './components/Sidebar'
import { TitleBar } from './components/TitleBar'
import { Icon } from './components/ui/Icon'

/**
 * 主窗口根。
 *
 * 结构固定为三层：标题栏 / 「侧栏 + 内容面」/ 播放条。
 * 内容面里的每个页面各占一个**常驻页面槽**（只换可见性，不卸载），
 * 于是切页时筛选条件、滚动位置、已加载的列表都还是离开时的样子。
 *
 * ★ 页面组件不许自己读路由：常驻之后，不活跃的那份实例读到的已经属于别人了。
 *   参数一律由页面槽经 props 传进去。
 */
const SKINS = ['default', 'forest', 'sun', 'sakura', 'ocean', 'graphite'] as const

/** 阶段一的占位页：每个页面槽先有自己的标题与空态，后续逐页替换成真实实现 */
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

export function App() {
  const [route, setRoute] = useState<NativeRoute>({ name: 'home' })
  const [query, setQuery] = useState('')
  const [skin, setSkin] = useState<(typeof SKINS)[number]>('default')
  const [mode, setMode] = useState<'light' | 'dark'>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  )

  // 皮肤与明暗暂时由这里直接写根节点，阶段三会换成设置页 / 换肤浮层的真实来源
  useEffect(() => {
    document.documentElement.dataset.theme = skin
  }, [skin])

  useEffect(() => {
    document.documentElement.dataset.mode = mode
  }, [mode])

  // 阶段一先跟随系统明暗（设置里的 theme=system 默认档），阶段二交给 useSettings
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => setMode(media.matches ? 'dark' : 'light')
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])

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

  const navigate = (id: NavId) => setRoute({ name: id })
  const cycleSkin = () => {
    const next = SKINS[(SKINS.indexOf(skin) + 1) % SKINS.length]
    setSkin(next)
  }

  const activeNav: NativeRoute['name'] =
    route.name === 'search' || route.name === 'login' ? 'library' : route.name

  const slots: { key: string; active: boolean; node: ReactNode }[] = [
    {
      key: 'home',
      active: route.name === 'home',
      node: (
        <StubPage title="首页" subtitle="最近在听、常听歌手与最近加入" hint="正在接入曲库数据…" />
      )
    },
    {
      key: 'library',
      active: route.name === 'library',
      node: (
        <StubPage
          title="曲库"
          subtitle="服务器曲库 / 文件夹 / 电台 / 本机文件"
          hint="正在接入分页与筛选…"
        />
      )
    },
    {
      key: 'playlists',
      active: route.name === 'playlists',
      node: <StubPage title="歌单" subtitle="全部歌单" hint="正在接入歌单列表…" />
    },
    {
      key: 'favorites',
      active: route.name === 'favorites',
      node: <StubPage title="我的收藏" subtitle="我喜欢的音乐" hint="正在接入收藏歌单…" />
    },
    {
      key: 'recent',
      active: route.name === 'recent',
      node: <StubPage title="最近播放" subtitle="本机记录，最多 200 首" hint="正在接入播放记录…" />
    },
    {
      key: 'search',
      active: route.name === 'search',
      node: (
        <StubPage
          title="搜索"
          subtitle={route.name === 'search' ? `关键词：${route.query}` : ''}
          hint="正在接入搜索接口…"
        />
      )
    },
    {
      key: 'settings',
      active: route.name === 'settings',
      node: (
        <StubPage
          title="设置"
          subtitle="外观 / 播放 / 曲库 / 缓存 / 网络 / 关于"
          hint="正在接入设置项…"
        />
      )
    }
  ]

  return (
    <div className="win">
      <TitleBar
        query={query}
        onQuery={setQuery}
        onSearch={(value) => {
          const text = value.trim()
          if (text) setRoute({ name: 'search', query: text })
        }}
        onTheme={cycleSkin}
        onSettings={() => setRoute({ name: 'settings' })}
        onMini={() => void window.songloft.mini.setOpen(true)}
      />

      <div className="shell-body">
        <Sidebar
          active={activeNav}
          onNavigate={navigate}
          playlists={[]}
          onPlaylist={() => setRoute({ name: 'playlists' })}
          onNewPlaylist={() => setRoute({ name: 'playlists' })}
        />

        <main className="main-scroll">
          <div className="page-host">
            {slots.map((slot) => (
              <section
                key={slot.key}
                className="page-slot"
                data-hidden={slot.active ? 'false' : 'true'}
                aria-hidden={!slot.active}
              >
                {slot.node}
              </section>
            ))}
          </div>
        </main>
      </div>

      <PlayerBar />
    </div>
  )
}
