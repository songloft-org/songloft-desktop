import { useEffect, useRef, useState } from 'react'

import { MINI_PANEL_DEFAULT_HEIGHT } from '@shared/ipc'

import { BigScreen } from './components/BigScreen'
import { ExtendedMode } from './components/ExtendedMode'
import type { ExtView } from './components/ExtensionsPane'
import { HomePane } from './components/HomePane'
import { MiniBar } from './components/MiniPlayer'
import { QueuePanel, type QueueRow } from './components/QueuePanel'
import { LibraryPane, LikedPane, PlaylistsPane, RecentPane } from './components/MusicPanes'
import { Overlay, type OverlayKind } from './components/Overlay'
import { MODES, PlayerBar } from './components/PlayerBar'
import { SettingsPane } from './components/SettingsPanel'
import { Sidebar } from './components/Sidebar'
import { SubtitleMode } from './components/SubtitleMode'
import { WinTopBar } from './components/WinTopBar'
import { recentTracks, type PaneId, type Track } from './lib/data'
import { useSettingsPane } from './state/useSettingsPane'
import { useUi } from './state/useUi'

/**
 * 主窗口根。
 *
 * ★ 这一版是**原型的 1:1 移植**：组件与版式照抄 `songloft-ui-react`，
 *   数据全部来自 `lib/data.ts` / `lib/dataset.ts` 的 mock，不接后端。
 *   播放、登录、设置都还是原型的本地状态 —— 下一阶段才把它们换成真实 store。
 * ★ 与原型的唯一结构差异：原型每个屏自绘一张 `.win` 卡片（设计稿画布上摆着多张），
 *   真实应用外面已经有一张 `.win`，所以这里直接铺满窗口。
 */
export function App() {
  const surface = useUi((state) => state.surface)
  const windowForm = useUi((state) => state.windowForm)
  const setWindowForm = useUi((state) => state.setWindowForm)
  const showSurface = useUi((state) => state.showSurface)
  const fullPlayer = useUi((state) => state.fullPlayer)
  const setFullPlayer = useUi((state) => state.setFullPlayer)

  const [pane, setPane] = useState<PaneId>('home')
  // 设置页的状态源 = 主进程 config.json；改完立即回写并刷新（见 useSettingsPane）
  const settings = useSettingsPane((state) => state.settings)
  const update = useSettingsPane((state) => state.update)
  const resetSettings = useSettingsPane((state) => state.reset)
  const [overlay, setOverlay] = useState<OverlayKind>(null)
  const [mode, setMode] = useState(1)
  const [playing, setPlaying] = useState(false)
  const [liked, setLiked] = useState(true)
  // 播放队列（mock）：初始取最近播放，当前曲 = 夜航星（与原型播放条文案一致）
  const [queue, setQueue] = useState<Track[]>(recentTracks)
  const [curIdx, setCurIdx] = useState(0)
  const curTrack = queue[curIdx]

  const playIdx = (index: number) =>
    setCurIdx(((index % queue.length) + queue.length) % queue.length)
  const nextTrack = () => {
    if (mode === 0 && queue.length > 1) {
      // 随机：挑一首与当前不同的
      setCurIdx((current) => {
        let next = current
        while (next === current) next = Math.floor(Math.random() * queue.length)
        return next
      })
      return
    }
    playIdx(curIdx + 1)
  }
  const prevTrack = () => playIdx(curIdx - 1)
  const removeIdx = (index: number) => {
    if (queue.length <= 1) return
    const next = queue.filter((_, key) => key !== index)
    setQueue(next)
    setCurIdx((current) =>
      index < current
        ? current - 1
        : index === current
          ? Math.min(current, next.length - 1)
          : current
    )
  }

  const [loggedIn, setLoggedIn] = useState(true)
  // 迷你形态的队列浮层（同一窗口内的展开态；窗口高度由主进程跟着改）
  const [miniQueueOpen, setMiniQueueOpen] = useState(false)
  // 桌面歌词：原型是独立的一屏（悬浮歌词条 + 字幕设置面板）。
  // ★ 主进程还没有字幕窗口，这一轮先以窗口内浮层呈现同一套 UI 供审核；
  //   接 API 的阶段再换成真正的置顶悬浮窗。
  const [subtitleOpen, setSubtitleOpen] = useState(false)
  const [dark, setDark] = useState(false)
  // 扩展页视图记忆：切走再回来仍落在上次打开的视图
  const [extensionView, setExtensionView] = useState<ExtView>('manage')
  // 设置页不进侧边栏：齿轮打开时记住来源页，关闭时回到那里
  const prevPane = useRef<PaneId>('home')
  const openSettings = () => {
    if (pane === 'settings') setPane(prevPane.current)
    else {
      prevPane.current = pane
      setPane('settings')
    }
  }

  // 字幕屏的歌词默认色要按明暗解析一次（与原型一致）
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const resolve = () => {
      setDark(settings.themeMode === 'dark' || (settings.themeMode === 'auto' && media.matches))
    }
    resolve()
    media.addEventListener('change', resolve)
    return () => media.removeEventListener('change', resolve)
  }, [settings.themeMode])

  // 皮肤 = data-theme（6 款）；明暗 = data-mode（auto 时由系统偏好解析）
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  useEffect(() => {
    const root = document.documentElement
    if (settings.themeMode !== 'auto') {
      root.dataset.mode = settings.themeMode
      return
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      root.dataset.mode = media.matches ? 'dark' : 'light'
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [settings.themeMode])

  useEffect(() => {
    document.documentElement.dataset.form = windowForm
  }, [windowForm])

  /*
   * 首帧后让主进程做一次 1px 尺寸往返，强制 Chromium 重算 draggable region。
   *
   * ★ 症状：有时刚启动时顶栏的按钮点不动、按下变成拖动窗口（空白反而正常），
   *   而任何一次窗口尺寸变化之后就恢复正常 —— 说明首帧算出的拖拽区域没有把
   *   `no-drag` 的按钮减掉。这一步成本极低，用户看不见。
   */
  useEffect(() => {
    const timer = window.setTimeout(() => void window.songloft.window.nudge(), 250)
    return () => window.clearTimeout(timer)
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

  // 启动时读盘（服务端项在后台对齐），并接住别的窗口改出来的配置
  useEffect(() => {
    void useSettingsPane
      .getState()
      .load()
      .catch((error: unknown) => {
        console.warn('[settings] 载入失败，暂用默认配置', error)
      })
    const off = window.songloft.on.settingsChanged((app) => useSettingsPane.getState().apply(app))
    return off
  }, [])

  // Esc 收起满窗播放
  useEffect(() => {
    if (!fullPlayer) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFullPlayer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullPlayer, setFullPlayer])

  const miniRows: QueueRow[] = queue.map((track, index) => ({
    idx: String(index + 1).padStart(2, '0'),
    tt: track.title,
    dur: track.duration.replace(/^0/, ''),
    cur: index === curIdx
  }))

  const toggleMiniQueue = () => {
    const next = !miniQueueOpen
    setMiniQueueOpen(next)
    void window.songloft.window.miniLayout({
      expanded: next,
      panelHeight: MINI_PANEL_DEFAULT_HEIGHT,
      menu: false
    })
  }

  const restoreMainWindow = () => {
    if (!miniQueueOpen) {
      setWindowForm('main')
      return
    }
    /*
     * ★ 必须等队列浮层收起完成再切形态：
     *   miniLayout 会把窗口 min/max 锁成展开尺寸，而 setForm 用的是同一组 bounds。
     *   两个 IPC 并发时后者会被前者的锁夹住 —— 界面已切回主形态，窗口却还是迷你尺寸。
     */
    setMiniQueueOpen(false)
    void window.songloft.window
      .miniLayout({ expanded: false, panelHeight: 0, menu: false })
      .then(() => setWindowForm('main'))
  }

  return (
    <>
      <div
        className="win"
        data-form={windowForm}
        data-auth={loggedIn ? 'authenticated' : 'guest'}
        data-fullplayer={fullPlayer}
      >
        <div className="form-main" data-hidden={windowForm !== 'main'}>
          <div className="surface-host">
            {/*
            ★ 两个内容面都常驻，并且**各自把自己的顶栏画在面内**（原型就是这么画的）。
              顶栏以前挂在 surface-host 外面，扩展态不渲染它 —— 切面时 surface-host 的高度
              会从 H-44 变成 H，整窗重新布局 + 重栅格，于是第一帧画不全（看起来「闪一下」）。
              放进面里之后，切面只是一次合成层切换，不再有尺寸变化。
          */}
            <div
              className="surface"
              data-hidden={surface !== 'native'}
              inert={surface !== 'native'}
            >
              <WinTopBar
                onTheme={() => setOverlay('theme')}
                onSettings={openSettings}
                onGotoMini={() => setWindowForm('mini')}
                onGotoExtended={() => showSurface('extensions')}
              />
              {/* 设置页是普通内容页：侧边栏常驻，齿轮只是把内容区切到设置面板 */}
              <div className="normal-body flex min-h-0 flex-1 [&_.content.on]:flex [&_.content]:mt-3 [&_.content]:hidden [&_.content]:flex-col [&_.content]:gap-3.5 [&_.content]:pb-[6px] [&_.content]:px-6.5">
                <Sidebar active={pane} onChange={setPane} />
                {pane === 'home' ? <HomePane onRandom={() => setPlaying(true)} /> : null}
                {pane === 'library' ? <LibraryPane /> : null}
                {pane === 'playlists' ? <PlaylistsPane /> : null}
                {pane === 'liked' ? <LikedPane /> : null}
                {pane === 'recent' ? <RecentPane /> : null}
                {pane === 'settings' ? (
                  <SettingsPane
                    settings={settings}
                    update={update}
                    onReset={resetSettings}
                    loggedIn={loggedIn}
                    onLogin={() => setLoggedIn(true)}
                    onLogout={() => setLoggedIn(false)}
                  />
                ) : null}
              </div>
              <PlayerBar
                mode={mode}
                onMode={() => setMode((current) => (current + 1) % MODES.length)}
                playing={playing}
                onToggle={() => setPlaying((current) => !current)}
                liked={liked}
                onLike={() => setLiked((current) => !current)}
                onGotoBig={() => setFullPlayer(true)}
                track={curTrack}
                onPrev={prevTrack}
                onNext={nextTrack}
                queue={queue}
                curIdx={curIdx}
                onPlayIdx={playIdx}
                onRemoveIdx={removeIdx}
                subtitleOn={subtitleOpen}
                onSubtitle={() => setSubtitleOpen((open) => !open)}
              />
            </div>

            <div
              className="surface"
              data-hidden={surface !== 'extensions'}
              inert={surface !== 'extensions'}
            >
              <ExtendedMode
                onGotoNormal={() => showSurface('native')}
                view={extensionView}
                onView={setExtensionView}
              />
            </div>
          </div>

          {subtitleOpen ? (
            <div
              className="absolute inset-0 z-[60] flex items-center justify-center bg-[rgba(0,0,0,.18)] p-6"
              onClick={(event) => {
                if (event.target === event.currentTarget) setSubtitleOpen(false)
              }}
            >
              <div
                className="max-h-full overflow-auto"
                onClick={(event) => event.stopPropagation()}
              >
                <SubtitleMode mode={dark ? 'dark' : 'light'} />
              </div>
            </div>
          ) : null}

          {fullPlayer ? (
            <div className="absolute inset-0 z-50">
              <BigScreen
                track={curTrack}
                playing={playing}
                onToggle={() => setPlaying((current) => !current)}
                onPrev={prevTrack}
                onNext={nextTrack}
                liked={liked}
                onLike={() => setLiked((current) => !current)}
                mode={mode}
                onMode={() => setMode((current) => (current + 1) % MODES.length)}
                onBack={() => setFullPlayer(false)}
              />
            </div>
          ) : null}
        </div>

        {/*
          迷你形态：同一个窗口、同一棵 React 树，只换 JSX 与窗口几何。
          所以播放状态（队列 / 当前曲 / 播放中）原地连续，不存在两份状态要对齐。
        */}
        <div className="form-mini" data-hidden={windowForm !== 'mini'}>
          <div className="mq-stage flex w-[300px] flex-col gap-1.5">
            <MiniBar
              initialPlaying={playing}
              playing={playing}
              queueOn={miniQueueOpen}
              songTitle={curTrack.title}
              songArtist={curTrack.artist}
              curTime="1:24"
              totalTime={curTrack.duration}
              onToggle={() => setPlaying((current) => !current)}
              onPrev={prevTrack}
              onNext={nextTrack}
              onRestore={restoreMainWindow}
              onQueue={toggleMiniQueue}
            />
            {miniQueueOpen ? <QueuePanel rows={miniRows} onClose={toggleMiniQueue} /> : null}
          </div>
        </div>
      </div>

      <Overlay
        kind={overlay}
        settings={settings}
        onTheme={(id) => update({ theme: id })}
        onThemeMode={(themeMode) => update({ themeMode })}
        onClose={() => setOverlay(null)}
      />
    </>
  )
}
