import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { MINI_PANEL_DEFAULT_HEIGHT } from '@shared/ipc'
import type { SubtitleLyricState } from '@shared/ipc'
import { findCurrentLine } from '@shared/lyric'
import type { PlayMode, Song as ServerSong } from '@shared/types'

import { getGithubProxy, getHttpProxy, getRandomSongs } from './api/endpoints'
import { AlbumPage } from './components/AlbumPage'
import { ArtistPage } from './components/ArtistPage'
import { BigScreen } from './components/BigScreen'
import { DlnaDialog } from './components/DlnaDialog'
import { ExtendedMode } from './components/ExtendedMode'
import type { ExtView } from './components/ExtensionsPane'
import { HomePane } from './components/HomePane'
import { LoginPage } from './components/LoginPage'
import { MiniForm } from './components/MiniForm'
import { PendingUpdateModal } from './components/PendingUpdateModal'
import { QueuePanel, type QueueRow } from './components/QueuePanel'
import { LibraryPane, LikedPane, PlaylistsPane, RecentPane } from './components/MusicPanes'
import { PlayerBar } from './components/PlayerBar'
import { SearchPane } from './components/SearchPane'
import { ServerCompatBanner } from './components/ServerCompatBanner'
import { SettingsPane } from './components/SettingsPanel'
import { Sidebar } from './components/Sidebar'
import { PlaylistMetaModal } from './components/ui/PlaylistMetaModal'
import { ToastHost } from './components/ui/ToastHost'
import { WinTopBar } from './components/WinTopBar'
import type { Track } from './lib/data'
import { displayArtist, formatVersion } from '@/lib/format'
import {
  guestFallback,
  navIdOf,
  restorableOf,
  routeOfNav,
  slotOf,
  startupRestoreRoute,
  type SlotName
} from './lib/route'
import { trackOf } from './lib/track-of'
import { planBackgroundUpdate } from './lib/update-background'
import { currentZoom } from './lib/use-free-drag'
import { useGlobalShortcuts } from './lib/use-global-shortcuts'
import { installAudioFocus } from './state/audio-focus'
import { subscribeCastState, useDlna } from './state/dlna'
import { installMediaCommands } from './state/media-commands'
import { songInfoOf, useSongInfo } from './state/song-info'
import { requireClient, useAuth } from './state/useAuth'
import { installClientUpdateProgress, useClientUpdate } from './state/useClientUpdate'
import { restoreLocalQueue } from './state/useLocalFiles'
import { usePlaylistCreate } from './state/usePlaylistCreate'
import {
  flushSessionState,
  installMediaSessionHandlers,
  installNowPlayingSync,
  primeAudio,
  usePlayer
} from './state/usePlayer'
import { usePlaylists } from './state/usePlaylists'
import { useRenderCacheReconcile } from './state/render-cache'
import { useSettings, watchSystemTheme } from './state/useSettings'
import { useSettingsPane } from './state/useSettingsPane'
import { useSearch } from './state/useSearch'
import { toast as pushToast } from './state/useToasts'
import {
  isEntityRoute,
  isLibraryRoute,
  isPlaylistRoute,
  routeFromPath,
  useUi,
  type EntityRoute,
  type LibraryRoute,
  type PlaylistRoute
} from './state/useUi'

/*
 * 全局「新建歌单」弹窗宿主：侧栏加号 / 首页新建入口经 usePlaylistCreate 触发，
 * 弹窗本体挂 App 根部（蒙版 fixed 天然盖整个窗口）。创建成功后借 openPlaylist
 * 切到歌单页并直接打开新歌单详情 —— 与侧栏点歌单同一套导航机制。
 * 模块级组件：App 每帧重渲不会换元素类型，弹窗内的输入不会被重置。
 */
function PlaylistCreateHost({ onOpenPlaylist }: { onOpenPlaylist: (id: number) => void }) {
  const open = usePlaylistCreate((s) => s.open)
  const closeCreate = usePlaylistCreate((s) => s.closeCreate)
  const authStatus = useAuth((s) => s.status)
  // ★ 订阅数组本体、map 交给 useMemo：zustand v5 的 selector 每次返回新引用
  //   会触发 useSyncExternalStore 无限重渲（React #185，整树挂掉）
  const playlists = usePlaylists((s) => s.playlists)
  const allNames = useMemo(() => playlists.map((p) => p.name), [playlists])
  if (!open) return null
  return (
    <PlaylistMetaModal
      mode="create"
      initial={{ name: '', desc: '' }}
      allNames={authStatus === 'authenticated' ? allNames : undefined}
      onSave={({ name, desc }) => {
        if (authStatus !== 'authenticated') {
          pushToast('先在侧栏「连接服务器」登录，再创建歌单', 'warning')
          return
        }
        void usePlaylists
          .getState()
          .create({ type: 'normal', name, description: desc || undefined })
          .then((pl) => {
            if (!pl) return // 失败：store 已出错误 toast，弹窗留着可重试
            closeCreate()
            onOpenPlaylist(pl.id)
          })
      }}
      onClose={closeCreate}
    />
  )
}

const EMPTY_TRACK: Track = { title: '', artist: '', album: '', duration: '--:--', cover: 'g1' }

/**
 * 原型播放模式按钮的档序（随机 → 列表循环 → 单曲循环）映射到后端 PlayMode
 * （PLAY_MODES = loop/single/random）。
 */
const PROTO_MODES: PlayMode[] = ['random', 'loop', 'single']

/**
 * 启动时悄悄查一次**客户端**更新（「客户端更新方式」控制它）。
 *
 * 为什么只查一次、只在启动时查：一个版本能用很久，更密的轮询除了给 GitHub 刷请求
 * （它还有频率限制）没有别的作用；真想主动看，设置里那颗「检查更新」会明说。
 *
 * **服务端不在这一条里**：服务端的升级要在服务器上动手，归连着服务器的人管 ——
 * 客户端不替他盯，设置里那颗「检查更新」就是给他用的。
 *
 * **全程静默**：没有新版本不说话、连不上也不说话 —— 启动时的后台动作不该冒泡成人要处理的
 * 东西。真有状况，去设置里点一次就知道原因。
 */
async function checkUpdatesInBackground(): Promise<void> {
  const { updateMode } = useSettings.getState().settings
  // 关闭更新：连代理都不读（那一趟也要请求后端）
  if (updateMode === 'off') return
  const client = requireClient()

  // 代理拿不到（后端不可达）就直连；客户端更新不该被后端可达性牵连
  const [githubProxy, httpProxy] = await Promise.all([
    getGithubProxy(client).catch(() => ''),
    getHttpProxy(client).catch(() => '')
  ])
  const [release, info] = await Promise.all([
    window.songloft.app.checkClientUpdate({ githubProxy, httpProxy }).catch(() => null),
    window.songloft.app.info().catch(() => null)
  ])

  const plan = planBackgroundUpdate(updateMode, release?.latestTag, info?.version)
  if (!release || plan === 'skip') return

  if (plan === 'download') {
    /*
     * 自动下载：借 useClientUpdate 那条现成的链路 —— 进度、同版本去重、待安装记录都在
     * 那一侧，它自己会在下完时 toast，这里不再多嘴。
     */
    useClientUpdate.setState({ check: release })
    await useClientUpdate.getState().download()
    return
  }
  pushToast(
    '客户端有新版本',
    'info',
    `${formatVersion(release.latestTag)} 已发布，可在「设置 → 关于 → 版本与更新」查看`
  )
}

/**
 * 主窗口根。
 *
 * ★ 组件与版式照抄 `songloft-ui-react`（原型的 1:1 移植）；数据层在逐步换真源：
 *   播放链路（播放条 / 大屏 / 迷你条 / 队列面板）已接 `usePlayer` 真状态，
 *   曲库 / 收藏 / 最近播放三页已接后端；其余页面与设置页登录态仍是原型本地状态。
 * ★ 与原型的唯一结构差异：原型每个屏自绘一张 `.win` 卡片（设计稿画布上摆着多张），
 *   真实应用外面已经有一张 `.win`，所以这里直接铺满窗口。
 */
export function App() {
  /*
   * 扩展资源缓存的失效上报：主窗口是会话与插件列表的唯一主人（迷你窗没有列表），
   * 只有这里能把后端版本 / 插件列表签名交给主进程比对，由它清掉插件会话里的旧 bundle。
   * 客户端版本那一路在启动时由主进程自己比对（见 main/render-cache.ts）。
   */
  useRenderCacheReconcile()

  /*
   * 安装包下载进度（主进程逐块推送）。装在**不带一次性守卫**的 effect 里：下载动辄几分钟，
   * 可能比一次 HMR 重新挂载活得更久 —— 装上就断的话进度会停在那一帧上（看着像卡死了）。
   */
  useEffect(() => installClientUpdateProgress(), [])

  /*
   * 退出前的落盘握手（契约见 shared/ipc.ts 的 appFlushRequest）：主进程先拦住关闭 / 退出，
   * 我们把还挂在定时器里的写盘（音量 400ms、队列 1500ms）立刻发出去，**等主进程写完**
   * 再回执 —— 不回执它就一直等着（超时兜底），回了才真的退。
   * ★ 不依赖会话与设置是否就位：启动途中被关掉，这两件事同样该落地。
   */
  useEffect(
    () =>
      window.songloft.app.onFlushRequest(() => {
        void flushSessionState()
          .catch(() => undefined)
          .then(() => window.songloft.app.flushDone())
      }),
    []
  )

  /*
   * 上次下载好的安装包：问一次主进程「还在不在、还能不能装」。这条记录跨重启存在，
   * 且**与登录态无关** —— 放在这里是为了让免登录（只听本地文件）那一趟也提示。
   * 主进程读的时候会顺手清掉不可用的记录（文件被删 / 已升级），拿到的就是能装的那一份。
   */
  useEffect(() => {
    void useClientUpdate.getState().loadPending()
  }, [])

  const surface = useUi((state) => state.surface)
  const windowForm = useUi((state) => state.windowForm)
  const setWindowForm = useUi((state) => state.setWindowForm)
  const showSurface = useUi((state) => state.showSurface)
  const fullPlayer = useUi((state) => state.fullPlayer)
  const setFullPlayer = useUi((state) => state.setFullPlayer)

  const route = useUi((s) => s.nativeRoute)
  const navigate = useUi((s) => s.navigate)
  const setNativeRoute = useUi((s) => s.setNativeRoute)
  const back = useUi((s) => s.back)
  const authStatus = useAuth((s) => s.status)
  const authBaseUrl = useAuth((s) => s.baseUrl)
  const authed = authStatus === 'authenticated'
  const slot = slotOf(route)
  /*
   * 免登录是纯本地播放器：读后端的页面一律让开，落回曲库的「本地」那一份。
   * ★ 引导期间（booting）**不动**：那时还不知道有没有会话，先判成「未登录」就会把已登录
   *   用户从首页踹走，而且再也回不去（bootstrap 落地后这条不会再触发）。
   */
  useEffect(() => {
    if (authStatus === 'booting') return
    const fallback = guestFallback(route, authed)
    if (fallback) setNativeRoute(fallback)
  }, [authStatus, authed, route, setNativeRoute])
  /*
   * 登录成功那一刻：如果人正停在「本地」那一份（免登录的落点），跟着切回服务器曲库 ——
   * 与旧实现里 LibraryPane 见 authed 变真就 setSrc('server') 是同一条行为。
   * 只认「false → true」这一次转变，登录后用户自己切回本地不会被赶走。
   */
  const wasAuthed = useRef(authed)
  useEffect(() => {
    if (!wasAuthed.current && authed && route.name === 'local') {
      setNativeRoute({ name: 'library' })
    }
    wasAuthed.current = authed
  }, [authed, route.name, setNativeRoute])
  // 侧栏 / 首页里的歌单入口都走路由；详情是 {name:'playlist',id}
  const openPlaylist = useCallback((id: number) => navigate({ name: 'playlist', id }), [navigate])
  /*
   * 歌单详情里的「全部歌单」：历史栈顶正好是歌单网格就 back（不额外压一条），
   * 否则直接跳网格（深链进来 / 从首页点开的场合）。
   */
  const closePlaylist = useCallback(() => {
    const [prev] = useUi.getState().history
    if (prev?.name === 'playlists') back()
    else navigate({ name: 'playlists' })
  }, [back, navigate])
  // 访问过的页面槽集合：page-keep 保活（见下方渲染处）。首次切到才挂载，之后永不卸载。
  const [startupRouteReady, setStartupRouteReady] = useState(false)
  const [visitedSlots, setVisitedSlots] = useState<ReadonlySet<SlotName>>(() => new Set())
  // 当前槽在渲染期就算已访问：等 effect 再加入会让默认首页在恢复路由前先画一帧、发请求。
  const mountedSlots = useMemo(() => {
    if (!startupRouteReady) return visitedSlots
    if (visitedSlots.has(slot)) return visitedSlots
    return new Set(visitedSlots).add(slot)
  }, [visitedSlots, slot, startupRouteReady])
  useEffect(() => {
    if (!startupRouteReady) return
    setVisitedSlots((prev) => (prev.has(slot) ? prev : new Set(prev).add(slot)))
  }, [slot, startupRouteReady])
  /*
   * 非活跃槽要拿「自己那一族最后停的路由」渲染：共用一份当前 route 的话，
   * 歌单详情 / 文件夹 / 来源会被别的页覆盖成另一个 id、另一个目录。
   */
  const lastLibraryRoute = useRef<LibraryRoute>({ name: 'library' })
  const lastPlaylistsRoute = useRef<PlaylistRoute>({ name: 'playlists' })
  /* 实体页各自一槽：从歌手页点进专辑页时，歌手页仍要按「上一位歌手」渲染（保活不失忆） */
  const lastArtistRoute = useRef<Extract<EntityRoute, { name: 'artist' }>>({
    name: 'artist',
    artist: ''
  })
  const lastAlbumRoute = useRef<Extract<EntityRoute, { name: 'album' }>>({
    name: 'album',
    album: ''
  })
  if (isLibraryRoute(route)) lastLibraryRoute.current = route
  if (isPlaylistRoute(route)) lastPlaylistsRoute.current = route
  if (isEntityRoute(route) && route.name === 'artist') lastArtistRoute.current = route
  if (isEntityRoute(route) && route.name === 'album') lastAlbumRoute.current = route
  // 设置页的状态源 = 主进程 config.json；改完立即回写并刷新（见 useSettingsPane）
  const settings = useSettingsPane((state) => state.settings)
  const update = useSettingsPane((state) => state.update)
  const resetSettings = useSettingsPane((state) => state.reset)
  // ── 播放状态：真源是 usePlayer（player-core / 镜像），这里只做选择与派生 ──
  // 刻意**不订阅** currentTime：那会让整个 App 每秒重渲。要时间读数的地方
  // （迷你形态）由 MiniForm 自己订阅（见下）。
  const playing = usePlayer((s) => s.playing)
  const playMode = usePlayer((s) => s.playMode)
  const playQueue = usePlayer((s) => s.queue)
  const cursor = usePlayer((s) => s.cursor)
  const playOrder = usePlayer((s) => s.order)
  // 歌曲信息集中在 song-info：曲库/元数据更新后队列与播放器跟着换封面，而不是抱着旧副本
  const songInfo = useSongInfo((s) => s.byId)
  const mode = Math.max(0, PROTO_MODES.indexOf(playMode))
  const rawSong: ServerSong | null =
    cursor >= 0 && playQueue.length ? (playQueue[playOrder[cursor] ?? cursor] ?? null) : null
  const curSong: ServerSong | null = rawSong ? songInfoOf(rawSong) : null
  // 原型组件吃展示行：队列行 / 当前曲都从后端模型派生
  const queue = useMemo(
    () => playQueue.map((song) => trackOf(songInfoOf(song))),
    // songInfo 变也要重算：它按 id 存着每首歌的最新一份
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playQueue, songInfo]
  )
  const curIdx = cursor >= 0 ? (playOrder[cursor] ?? cursor) : 0
  const curTrack = curSong ? trackOf(curSong) : EMPTY_TRACK

  const onToggle = () => void usePlayer.getState().toggle()
  const onPrev = () => void usePlayer.getState().previous()
  const onNext = () => void usePlayer.getState().next()
  /*
   * ★ 队列面板的行序是**队列顺序**（`queue` 由 playQueue.map 得来），不是播放顺序：
   *   行上的「当前项」判据也是队列下标（curIdx = playOrder[cursor]）。所以这两个回调拿到的
   *   已经是队列下标，原样交给 jumpTo / removeFromQueue 即可。
   *   曾经在这里再套一层 `playOrder[index]`：非随机模式下 order 恒等看不出问题，一旦切到
   *   随机（order 是洗牌排列），点一行会播另一首、删一行会删另一首。
   */
  const onPlayIdx = (index: number) => void usePlayer.getState().jumpTo(index)
  const onRemoveIdx = (index: number) => usePlayer.getState().removeFromQueue([index])
  const onMode = () => {
    const next = PROTO_MODES[(mode + 1) % PROTO_MODES.length]
    void usePlayer.getState().setPlayMode(next)
  }

  // 收藏红心：读真实收藏集合（内置歌单），有会话就同步一次
  const favoriteIds = usePlaylists((s) => s.favoriteIds)
  useEffect(() => {
    if (authed) void usePlaylists.getState().loadFavorites()
  }, [authed])
  const liked = curSong ? favoriteIds.has(curSong.id) : false
  const onLike = () => {
    if (!curSong) return
    void usePlaylists.getState().setFavorite(curSong.id, !favoriteIds.has(curSong.id))
  }

  // 首页「随机播放」：/songs/random 拉 200 首直接起播
  const playRandom = () => {
    const client = useAuth.getState().client
    if (!client) return
    void getRandomSongs(client, { limit: 200 })
      .then((res) => {
        if (res.songs.length) {
          return usePlayer.getState().playSongs(res.songs, 0, { type: 'random', key: 'random' })
        }
      })
      .catch(() => undefined)
  }

  /*
   * 播放核心的启动编排：音量/播放模式先就位，再恢复上次的队列，最后决定停在哪一页。
   * ★ 必须等两条异步引导线落地再跑（main.tsx 里它们都不被 await）：
   *   · useSettings.load() —— 音量/播放模式的真源，没就位 primeAudio 写的是默认值；
   *   · useAuth.bootstrap() —— restoreLastQueue 要拿 client 反查队列歌曲，
   *     status 还在 booting 时 client 必为 null，恢复会静默早退（冷启动「上次队列」丢失）。
   *   两条都就位只跑一次（bootedRef 防重入；StrictMode 双挂载也安全）。
   */
  const authReady = useAuth((s) => s.status !== 'booting')
  const settingsReady = useSettings((s) => s.loaded)
  const bootedRef = useRef(false)
  useEffect(() => {
    if (!authReady || !settingsReady || bootedRef.current) return
    bootedRef.current = true
    primeAudio()
    /*
     * 会话还原分两条记录：登录态是在线队列（按 id 反查），免登录是本机文件队列
     * （按路径重建，见 useLocalFiles）。两份互不覆盖，所以按当前会话选一份。
     */
    if (useAuth.getState().status === 'authenticated') {
      void usePlayer
        .getState()
        .restoreLastQueue()
        .catch(() => undefined)
    } else {
      void restoreLocalQueue().catch(() => undefined)
    }

    /*
     * 「启动时」落点（见 uiSettings.startup 与 AppSettings.lastPane）：
     *   · 1 = 打开首页（当前默认落点，什么都不用做）；
     *   · 0 = 恢复上次播放 → 回到上次停留的那一页。
     * ★ 迷你形态（双击文件启动）不恢复落点：那一趟用户要的是「放这一首」，
     *   不是「回到上次看的页面」。
     * ★ 免登录没有首页可去，落回曲库的「本地」那一份（见 lib/route 的 routeOfRestorable）。
     * ★ 走 setNativeRoute：恢复落点不是用户走的一步，不该进历史 —— 否则 Alt+← 会退到首页。
     */
    const { settings } = useSettings.getState()
    const authenticated = useAuth.getState().status === 'authenticated'
    const restored = startupRestoreRoute({
      ready: true,
      startup: settings.uiSettings?.startup,
      lastPane: settings.lastPane,
      authed: authenticated
    })
    if (restored && useUi.getState().windowForm === 'main') setNativeRoute(restored)
    // 与路由更新同一轮放行页面槽：此前 visitedSlots 为空，默认首页不会抢先挂载/请求。
    setStartupRouteReady(true)
  }, [authReady, settingsReady, setNativeRoute])

  /*
   * 记住停在哪个页面：设置页「启动时 = 恢复上次播放」靠它（见 AppSettings.lastPane）。
   *
   * ★ 只记侧栏那五项：设置页、搜索结果、歌单详情都是带参数或过路的页面，恢复了反而怪。
   * ★ 必须等设置加载完再写（settingsReady）—— 否则冷启动时会抢在设置读回来之前把
   *   「上次那一页」覆写成初始的 home，上面那次恢复就永远读不到真值。
   * ★ 600ms 合并：连点几次侧栏只写一次盘。
   */
  const restorable = restorableOf(route)
  useEffect(() => {
    if (!settingsReady || !restorable) return
    const timer = window.setTimeout(() => {
      void useSettings.getState().patch({ lastPane: restorable })
    }, 600)
    return () => window.clearTimeout(timer)
  }, [restorable, settingsReady])

  /*
   * 启动时按「客户端更新方式」查一次更新（与旧版同一口径：只在登录后、设置就位时跑一次）。
   * ★ 只在登录后：代理与版本比较都依赖服务端那侧，免登录时也没有可查的会话。
   * ★ ref 防重入：设置与会话两条异步线谁后到都只跑一次，StrictMode 双挂载也安全。
   * ★ 失败一律吞掉（见 checkUpdatesInBackground 的注释）—— 后台动作不冒错。
   */
  const updateCheckedRef = useRef(false)
  useEffect(() => {
    if (!settingsReady || authStatus !== 'authenticated' || updateCheckedRef.current) return
    updateCheckedRef.current = true
    void checkUpdatesInBackground().catch(() => undefined)
  }, [settingsReady, authStatus])

  // 登录页是一个目的地（侧栏「连接服务器」/ 设置「切换账号」/ 退出登录都会走进来）：
  // status 压成 unauthenticated 且 guest 放下（见 useAuth.openLogin / logout）时整屏浮出，
  // 关掉它回到免登录的主界面。设置面板的账号区由此前那份假 state 改读这里同一份真状态。
  const guest = useAuth((s) => s.guest)
  const showLogin = authStatus === 'unauthenticated' && !guest
  // 迷你形态的队列浮层（同一窗口内的展开态；窗口高度由主进程跟着改）
  const [miniQueueOpen, setMiniQueueOpen] = useState(false)
  // DLNA 框开着没（全局 store；迷你形态开着时舞台要垫出框体高度，见下方垫片）
  const dlnaDialogOpen = useDlna((s) => s.dialogOpen)
  const openDlnaDialog = useDlna((s) => s.openDialog)
  const closeDlnaDialog = useDlna((s) => s.closeDialog)

  /* ── 迷你舞台：舞台 = 迷你条块本身（用户拍板：条块紧贴舞台边缘、无位移）——
     舞台是一片透明 grid 容器，尺寸由条块内容直接撑出（无 margin、无余量 padding、
     零包络计算）；RO 只量舞台上报主进程（窗口尺寸只有主进程改得动）。
     移动窗口走条块自身的原生拖拽区（根 .m-body 的 .titlebar drag：封面、歌曲
     信息 / 时间），控制层 .m-h 与进度条 .m-prog 显式 no-drag 保证按钮 / 滑条
     可点 —— 原「条块在舞台里自由拖动」
     （useFreeDrag + 拖动撑大舞台）机制随「无位移」要求整体退役。 */

  const miniStageRef = useRef<HTMLDivElement>(null)
  // 桌面歌词窗（独立 BrowserWindow，见 main/subtitle-window.ts）：这里只管
  // 「开 / 关 + 把歌词快照推过去」—— 窗口自己不持有任何播放状态。
  const [subtitleWinOpen, setSubtitleWinOpen] = useState(false)
  // 供不随渲染重跑的接线读当下状态（媒体命令的 toggleLyrics 用它，见下面那条 effect）
  const subtitleWinOpenRef = useRef(false)
  subtitleWinOpenRef.current = subtitleWinOpen

  /*
   * 系统媒体控件（Media Session → Chromium 自动映射成 Linux 的 MPRIS / Windows 的 SMTC）
   * 与托盘命令的落点：播放器永远在这个窗口里，主进程把托盘 / 媒体键命令直接送过来。
   * 「toggleLyrics」开的是共享的桌面歌词窗。
   * ★ 装/摘配对，随设置 / 会话就位跑一次即可；HMR 重挂也安全（cleanup 先摘）。
   */
  useEffect(() => {
    if (!authReady || !settingsReady) return
    const disposers = [
      installMediaSessionHandlers(),
      installNowPlayingSync(),
      /*
       * 音频焦点：音乐与扩展页不会同时出声（后起者胜，见 state/audio-focus）。
       * 与上面几项同批安装、同批摘除 —— 它订阅的是播放器与投送状态，早装晚装都会漏事件。
       */
      installAudioFocus(),
      installMediaCommands({
        toggleLyrics: () => void window.songloft.subtitle.setOpen(!subtitleWinOpenRef.current)
      })
    ]
    return () => disposers.forEach((dispose) => dispose())
  }, [authReady, settingsReady])

  /*
   * 应用菜单发来的跳转（窗口无边框看不到菜单栏，但 `Ctrl/Cmd + ,` 照旧生效）。
   * 菜单在扩展面时也要能进设置，所以先切回原生面；只认 routeFromPath 认识的路径。
   */
  useEffect(() => {
    return window.songloft.on.navigate((path) => {
      const next = routeFromPath(path)
      if (!next) return
      showSurface('native')
      navigate(next)
    })
  }, [navigate, showSurface])

  /*
   * 全局快捷键（判定在 lib/shortcuts，安装点只管把动作落给 store）。
   * ★ 只在主窗口装这一份；迷你形态共用同一个 App，所以播放类键在迷你条上也生效。
   * ★ 动作全部从 getState() 现取，不订阅播放状态 —— 否则每帧时间变化都会重装监听。
   */
  useGlobalShortcuts({
    'play-pause': () => void usePlayer.getState().toggle(),
    next: () => void usePlayer.getState().next(false),
    prev: () => void usePlayer.getState().previous(),
    back: () => useUi.getState().back(),
    'focus-search': () => {
      useUi.getState().showSurface('native')
      useSearch.getState().requestFocus()
    },
    'volume-up': () => {
      const player = usePlayer.getState()
      player.setVolume(player.volume + 0.05)
    },
    'volume-down': () => {
      const player = usePlayer.getState()
      player.setVolume(player.volume - 0.05)
    },
    favorite: () => {
      const song = usePlayer.getState().currentSong()
      if (song) void usePlaylists.getState().toggleFavorite(song)
    },
    'toggle-lyrics': () => void window.songloft.subtitle.setOpen(!subtitleWinOpenRef.current)
  })

  /*
   * 歌词快照推流：订阅播放核心，行号变化 / 歌词更换 / 播放状态变化时推一份三行窗口。
   * ★ 推轻的那一半（三行文本 + 当前句的逐字时间轴），不是整份歌词 —— 歌词可能上百行，
   *   每次行进整份重发纯属白烧；歌词窗也只需要画这三行（见 SubtitleLyricState 的说明）。
   * ★ 进度微调（subtitleLyricOffset）在**这里**换算：pos = currentTime + offset，
   *   行定位与逐字区间都用 pos —— 歌词窗只做「position 落在哪个区间」的比较，
   *   不背任何偏移知识。偏移改动经 settingsChanged 到达（本窗的 useSettings 不一定
   *   同步那份广播），就地更新并 force 补一份。
   * ★ 当前句带逐字时间轴时**每个 tick 都推**（position 在变，亮起跟着走）；
   *   纯文本歌词维持原来的「行变了才推」。
   * ★ 窗口的接线可能比窗口晚到（HMR / 渲染层刷新重装）：挂载时主动问一句开着没
   *   （能问就别指望推），开着就立刻补一份快照。
   */
  useEffect(() => {
    let pushedLine = Number.NaN
    let pushedPlaying: boolean | null = null
    let pushedLyrics: unknown = null
    let pushedPos = Number.NaN
    /** 上次推的当前歌（引用比较）：切歌要立刻重推标题栏的歌名 / 歌手 */
    let pushedSong: unknown = null
    /** 加载/失败态也是快照的一部分：歌词窗的重试按钮看它们，变化必须立刻推 */
    let pushedFailed: boolean | null = null
    let pushedLoading: boolean | null = null
    let offset = useSettings.getState().settings.subtitleLyricOffset

    const push = (force = false): void => {
      const s = usePlayer.getState()
      const lyrics = s.lyrics
      const lines = lyrics?.lines ?? []
      const pos = s.currentTime + offset
      const idx = lines.length ? findCurrentLine(lines, pos) : -1
      /* 前奏阶段（还没唱到第一句时间点）：findCurrentLine 返回 -1，快照 cur 会是
         空串、歌词窗开头一片空白 —— 改把第一句先推过去当当前句。第一句的逐字
         时间轴都落在 pos 之后，渲染层整句按未播放色暗显（天然就是「预显示」）；
         到第一句时间点 findCurrentLine 自然返回 0，进度照常接管。 */
      const effIdx = idx === -1 && lines.length > 0 ? 0 : idx
      const line = effIdx >= 0 && effIdx < lines.length ? lines[effIdx] : null
      // 词区间：end = 下一词起点；句尾兜底用下一行起点（没有下一行就多给一拍）
      const rawWords = line?.words ?? []
      const words = rawWords.map((w, i) => ({
        text: w.text,
        start: w.time,
        end:
          i + 1 < rawWords.length
            ? rawWords[i + 1].time
            : effIdx + 1 < lines.length
              ? lines[effIdx + 1].time
              : w.time + 5
      }))
      // 逐字行位置每 tick 都在变，必须推；纯文本行维持「行变了才推」
      const song = s.currentSong()
      const changed =
        effIdx !== pushedLine ||
        s.playing !== pushedPlaying ||
        lyrics !== pushedLyrics ||
        pos !== pushedPos ||
        song !== pushedSong ||
        s.lyricFailed !== pushedFailed ||
        s.lyricsLoading !== pushedLoading ||
        words.length > 0
      if (!force && !changed) return
      pushedLine = effIdx
      pushedPlaying = s.playing
      pushedLyrics = lyrics
      pushedPos = pos
      pushedSong = song
      pushedFailed = s.lyricFailed
      pushedLoading = s.lyricsLoading
      const state: SubtitleLyricState = {
        prev: effIdx > 0 ? lines[effIdx - 1].text : '',
        cur: line?.text ?? '',
        next: effIdx >= 0 && effIdx + 1 < lines.length ? lines[effIdx + 1].text : '',
        songTitle: song?.title ?? null,
        songArtist: song ? displayArtist(song.artist) : null,
        hasLyric: lines.length > 0,
        lyricFailed: s.lyricFailed,
        lyricLoading: s.lyricsLoading,
        playing: s.playing,
        position: pos,
        words
      }
      void window.songloft.subtitle.push(state)
    }

    void window.songloft.subtitle.isOpen().then((open) => {
      setSubtitleWinOpen(open)
      if (open) push(true)
    })
    const offOpen = window.songloft.subtitle.onOpen((open) => {
      setSubtitleWinOpen(open)
      if (open) push(true)
    })
    // 歌词窗报到 ready 时主进程转来「在要快照」：补一份当前的
    const offRequest = window.songloft.subtitle.onRequest(() => push(true))
    // 歌词窗的重试按钮被点了：重拉当前曲的歌词，结果经常规快照推回去
    const offRetry = window.songloft.subtitle.onRetryLyric(
      () => void usePlayer.getState().reloadLyrics()
    )
    // 偏移在歌词窗那边改的：广播到达就换算基准更新一份，行定位立刻跟着挪
    const offSettings = window.songloft.on.settingsChanged((app) => {
      offset = app.subtitleLyricOffset
      push(true)
    })
    // 播放核心每次状态变化（含 currentTime 的常规跳动）都过一遍 push，由它自己去重
    const unsub = usePlayer.subscribe(() => push())
    return () => {
      offOpen()
      offRequest()
      offRetry()
      offSettings()
      unsub()
    }
  }, [])

  // 扩展页视图记忆：切走再回来仍落在上次打开的视图
  const [extensionView, setExtensionView] = useState<ExtView>('manage')
  // 设置页不进侧边栏：齿轮是开关 —— 已在设置页就退回来处，否则压一条历史再进去
  const openSettings = () => {
    if (route.name === 'settings') {
      if (useUi.getState().history.length) back()
      else setNativeRoute({ name: 'home' })
      return
    }
    navigate({ name: 'settings' })
  }
  // 搜索结果页：顶栏提交关键词后从当前页切过去；「返回上一页」就是后退一步
  const openSearch = () => {
    if (route.name === 'search') return
    navigate({ name: 'search' })
  }

  /*
   * ★ `<html>` 上的 data-theme / data-mode 与全部外观变量**只有一个写入者**：
   *   useSettings 的 applyToDocument（见 state/useSettings.ts）。这里原先还有两份重复的
   *   effect —— 从 useSettingsPane 的 ClientUiSettings 读 theme / themeMode 再写一遍。
   *   两个事实源各写一半，最终值取决于谁后跑；而皮肤、明暗、主题色本来就是同一份配置的
   *   两个视图（`store.ts` 读盘时已把顶层对齐过），不需要在界面上再解析一遍。
   * ★ 系统明暗切换仍要跟：watchSystemTheme 是那条链的既有实现，
   *   `theme === 'system'` 时重跑一次 applyToDocument。
   */
  useEffect(() => watchSystemTheme(), [])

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

  /*
   * 启动时读盘，并接住别的窗口改出来的配置。
   * ★ 这里**只读本机 config.json**，一个请求都不发：服务端那几项要 token 才读得到，
   *   而 App 挂载时 bootstrap 多半还没把 token 装上（见 useSettingsPane.syncServer）。
   */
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

  /*
   * 会话一就位就把服务端那几项设置对齐一次（服务端是这些项的权威来源）。
   * ★ 必须等 status 变成 authenticated：那一步在 bootstrap 里排在「装 token → 校验会话」之后，
   *   此时请求才带得上 Authorization。换服务器（baseUrl 变）或重新登录都要再对齐一次，
   *   所以拿 baseUrl 当去重键，并在离开登录态时把它清掉。
   */
  const syncedServerRef = useRef<string | null>(null)
  useEffect(() => {
    if (authStatus !== 'authenticated' || !authBaseUrl) {
      syncedServerRef.current = null
      return
    }
    if (syncedServerRef.current === authBaseUrl) return
    syncedServerRef.current = authBaseUrl
    void useSettingsPane
      .getState()
      .syncServer()
      .catch((error: unknown) => {
        // 读不到不是错误：本机那份设置照常显示（后端不可达时页面仍然可用）
        console.warn('[settings] 服务端设置读取失败，沿用本机值', error)
      })
  }, [authStatus, authBaseUrl])

  /* Esc 收起满窗播放只由 BigScreen 自己的 window 监听处理：
     它要按「队列浮层 → DLNA 对话框 → 退出大屏」的优先级拦截。这里若再挂一份，
     App 的监听先注册会先跑，队列开着按 Esc 会直接退出大屏，浮层优先级形同虚设。 */

  // 投送（DLNA）：接住主进程推来的设备状态（2 秒一轮，含「这一首播完了」的一次性事件），
  // 并接回可能还开着的投送会话 —— 会话在主进程常驻，渲染层刷新 / 重开窗口后
  // 设备这会儿可能还在放，不接回来界面就会以为没在投送（没有会话时 sync 自己安静退出）
  useEffect(() => {
    const disposeCast = subscribeCastState()
    void useDlna.getState().sync()
    return disposeCast
  }, [])

  const miniRows: QueueRow[] = queue.map((track, index) => ({
    idx: String(index + 1).padStart(2, '0'),
    tt: track.title,
    dur: track.duration.replace(/^0/, ''),
    cur: index === curIdx,
    cv: track.coverUrl ?? null,
    cg: track.cover,
    artist: track.artist
  }))

  /*
   * 迷你窗口尺寸的上报：舞台尺寸一变（拖动顶大 / 队列开合 / 条块内容变化）就经
   * stage RO 报给主进程。原来 toggleMiniQueue / restoreMainWindow 里的显式
   * miniLayout 调用（老公式粗调）退役了 —— 舞台化后包络只有渲染层算得准，
   * 单一上报点不再有「两次传参之间的中间尺寸」。
   * RO 的首轮回调顺带兜住 enterMini 那份老公式占位（第一次进迷你 / 主进程重启）。
   * expanded 等三个量在 stage 模式下主进程不看，从 ref 读只为如实填写。
   * （舞台是 grid 内容撑尺寸的容器 —— 与字幕窗同款，自身无需 JS 量包络。）
   */
  const miniQueueOpenRef = useRef(miniQueueOpen)
  miniQueueOpenRef.current = miniQueueOpen

  useLayoutEffect(() => {
    if (windowForm !== 'mini') return
    const el = miniStageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const zoom = currentZoom()
      void window.songloft.window.miniLayout({
        expanded: miniQueueOpenRef.current,
        panelHeight: MINI_PANEL_DEFAULT_HEIGHT,
        menu: false,
        stage: {
          width: Math.ceil(el.offsetWidth * zoom),
          height: Math.ceil(el.offsetHeight * zoom)
        }
      })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [windowForm])

  /* 队列浮层只是开 / 关一个 state —— 窗口尺寸由舞台 RO 链条接管（舞台被条块
     内容撑大 → stage RO 上报），不需要这里再插一手。
     ★ 迷你形态两个展开面板互斥：开队列先收 DLNA 框（反向在 form-mini 的
       onCast 包装里）。DLNA 框不是队列的兄弟面板就是内联排在一列，同时开着
       会叠出两截互不相干的面板。 */
  const toggleMiniQueue = () => {
    if (dlnaDialogOpen) closeDlnaDialog()
    setMiniQueueOpen((v) => !v)
  }

  /*
   * 还原主形态：不再需要「先 miniLayout 收起再切形态」的时序链 —— 舞台化后这里
   * 不发 miniLayout，而 exitMini 本来就会先松掉 min/max 再摆尺寸，锁夹不住。
   * 队列先收只是让主形态挂载时队列浮层不残留（它本来就是迷你舞台里的东西）。
   */
  const restoreMainWindow = () => {
    setMiniQueueOpen(false)
    setWindowForm('main')
  }

  return (
    <>
      <div
        className="win"
        data-form={windowForm}
        data-auth={authStatus === 'authenticated' ? 'authenticated' : 'guest'}
        data-fullplayer={fullPlayer}
      >
        <div className="form-main" data-hidden={windowForm !== 'main'}>
          {showLogin ? (
            <LoginPage />
          ) : (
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
                  authed={authed}
                  onSettings={openSettings}
                  onGotoMini={() => setWindowForm('mini')}
                  onGotoExtended={() => showSurface('extensions')}
                  onSearch={openSearch}
                />
                <ServerCompatBanner />
                {/* 设置页是普通内容页：侧边栏常驻，齿轮只是把内容区切到设置面板 */}
                <div className="normal-body flex min-h-0 flex-1 [&_.content.on]:flex [&_.content:not([data-pane='pl-detail'])]:mt-3 [&_.content]:hidden [&_.content]:flex-col [&_.content]:gap-3.5 [&_.content]:pb-[6px] [&_.content]:px-6.5">
                  <Sidebar
                    active={navIdOf(route)}
                    onChange={(id) => navigate(routeOfNav(id))}
                    onOpenPlaylist={openPlaylist}
                  />
                  {/*
                ★ 页面保活：访问过的槽常驻挂载，切走只 display:none —— 分页进度 / 滚动
                  位置 / 筛选状态全保留，切回零请求（数据过期重拉由各页的 TTL 裁决，见 stale.ts）。
                  首次访问才挂载：启动不会几个页一起发请求。
                ★ 曲库四种内容（library/folders/radio/local）共用一槽：一个 LibraryPane 实例，
                  筛选与已加载分页在来源之间共享；路由仍决定它渲染哪一份。
                */}
                  {authed && mountedSlots.has('home') ? (
                    <div
                      className="page-keep home-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'home' ? 'true' : undefined}
                    >
                      <HomePane
                        active={surface === 'native' && slot === 'home'}
                        onRandom={playRandom}
                        onNavigate={(next) => navigate(routeOfNav(next))}
                        onOpenPlaylist={openPlaylist}
                        onOpenArtist={(artist) => navigate({ name: 'artist', artist })}
                        onOpenAlbum={(album, artist) => navigate({ name: 'album', album, artist })}
                      />
                    </div>
                  ) : null}
                  {mountedSlots.has('library') ? (
                    <div
                      className="page-keep lib-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'library' ? 'true' : undefined}
                    >
                      <LibraryPane
                        route={lastLibraryRoute.current}
                        active={surface === 'native' && slot === 'library'}
                      />
                    </div>
                  ) : null}
                  {mountedSlots.has('playlists') ? (
                    <div
                      className="page-keep lib-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'playlists' ? 'true' : undefined}
                    >
                      <PlaylistsPane
                        detailId={
                          lastPlaylistsRoute.current.name === 'playlist'
                            ? lastPlaylistsRoute.current.id
                            : null
                        }
                        active={surface === 'native' && slot === 'playlists'}
                        onOpen={openPlaylist}
                        onBack={closePlaylist}
                      />
                    </div>
                  ) : null}
                  {mountedSlots.has('favorites') ? (
                    <div
                      className="page-keep lib-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'favorites' ? 'true' : undefined}
                    >
                      <LikedPane active={surface === 'native' && slot === 'favorites'} />
                    </div>
                  ) : null}
                  {mountedSlots.has('recent') ? (
                    <div
                      className="page-keep lib-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'recent' ? 'true' : undefined}
                    >
                      <RecentPane active={surface === 'native' && slot === 'recent'} />
                    </div>
                  ) : null}
                  {mountedSlots.has('search') ? (
                    <div
                      className="page-keep lib-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'search' ? 'true' : undefined}
                    >
                      <SearchPane
                        active={surface === 'native' && slot === 'search'}
                        onBack={back}
                        onOpenPlaylist={openPlaylist}
                      />
                    </div>
                  ) : null}
                  {/* 歌手页 / 专辑页：从歌曲右键菜单与首页入口进入，各自一槽保活 */}
                  {mountedSlots.has('artist') ? (
                    <div
                      className="page-keep lib-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'artist' ? 'true' : undefined}
                    >
                      <ArtistPage
                        route={lastArtistRoute.current}
                        active={surface === 'native' && slot === 'artist'}
                      />
                    </div>
                  ) : null}
                  {mountedSlots.has('album') ? (
                    <div
                      className="page-keep lib-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'album' ? 'true' : undefined}
                    >
                      <AlbumPage
                        route={lastAlbumRoute.current}
                        active={surface === 'native' && slot === 'album'}
                      />
                    </div>
                  ) : null}
                  {mountedSlots.has('settings') ? (
                    <div
                      className="page-keep lib-outer flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
                      data-hidden={slot !== 'settings' ? 'true' : undefined}
                    >
                      <SettingsPane settings={settings} update={update} onReset={resetSettings} />
                    </div>
                  ) : null}
                </div>
                <PlayerBar
                  mode={mode}
                  onMode={onMode}
                  playing={playing}
                  onToggle={onToggle}
                  liked={authed ? liked : undefined}
                  onLike={authed ? onLike : undefined}
                  onGotoBig={() => {
                    // 没有歌时大屏没有内容可亮（curTrack 只是 EMPTY_TRACK 占位），入口不响应
                    if (curSong) setFullPlayer(true)
                  }}
                  track={curTrack}
                  onPrev={onPrev}
                  onNext={onNext}
                  queue={queue}
                  curIdx={curIdx}
                  onPlayIdx={onPlayIdx}
                  onRemoveIdx={onRemoveIdx}
                  subtitleOn={subtitleWinOpen}
                  onSubtitle={() => void window.songloft.subtitle.setOpen(!subtitleWinOpen)}
                />
              </div>

              <div
                className="surface"
                data-hidden={surface !== 'extensions'}
                inert={surface !== 'extensions'}
              >
                <ExtendedMode
                  active={surface === 'extensions'}
                  onGotoNormal={() => showSurface('native')}
                  view={extensionView}
                  onView={setExtensionView}
                />
              </div>
            </div>
          )}

          {fullPlayer ? (
            /*
             * 大屏铺满整窗（inset-0 随窗口/分辨率缩放自适应，无留边无黑边）。
             * 毛玻璃 = 不透明底 + 当前封面糊成的大色块（BigScreen 内，旧 renderer
             * 满窗播放的同款做法）—— 不用 backdrop-filter：透明无边框窗口在
             * Wayland / iGPU 上整窗采样不可靠，最大化时几乎必挂。
             */
            <div className="absolute inset-0 z-50">
              <BigScreen
                track={curTrack}
                playing={playing}
                onToggle={onToggle}
                onPrev={onPrev}
                onNext={onNext}
                liked={authed ? liked : undefined}
                onLike={authed ? onLike : undefined}
                mode={mode}
                onMode={onMode}
                onBack={() => setFullPlayer(false)}
                queue={queue}
                curIdx={curIdx}
                onPlayIdx={onPlayIdx}
                onRemoveIdx={onRemoveIdx}
                subtitleOn={subtitleWinOpen}
                onSubtitle={() => void window.songloft.subtitle.setOpen(!subtitleWinOpen)}
              />
            </div>
          ) : null}

          {/*
            投送设备选择（控制栏 / 大屏那颗投送钮点出来；自己 portal 到 .win）。
            ★ 只在主形态挂载：.win 是 form-main 与 form-mini 的共同父容器，portal
              落在 form-main 的 display:none 作用范围**之外** —— 迷你形态下若不摘，
              蒙版模态照常渲染，和 form-mini 里的内联面板叠出两个 DLNA。
          */}
          {windowForm === 'main' ? <DlnaDialog /> : null}
        </div>

        {/*
          迷你形态：同一个窗口、同一棵 React 树，只换 JSX 与窗口几何。
          所以播放状态（队列 / 当前曲 / 播放中）原地连续，不存在两份状态要对齐。
        */}
        <div className="form-mini" data-hidden={windowForm !== 'mini'}>
          {/*
            舞台 = 迷你条块本身（用户拍板：紧贴边缘、无位移）：完全透明的 grid 容器，
            尺寸由条块内容直接撑出 —— 无摆放 margin、无余量 padding、零包络计算；
            RO 只量它上报主进程钉窗口。移动窗口走条块自身的原生拖拽区
            （根 .m-body 的 .titlebar drag：封面、歌曲信息 / 时间）。
          */}
          <div ref={miniStageRef} className="mini-stage">
            <div className="mq-stage flex w-[300px] flex-col gap-1.5">
              <MiniForm
                track={curTrack}
                playing={playing}
                onToggle={onToggle}
                onPrev={onPrev}
                onNext={onNext}
                mode={mode}
                onMode={onMode}
                queueOn={miniQueueOpen}
                onRestore={restoreMainWindow}
                onQueue={toggleMiniQueue}
                subtitleOn={subtitleWinOpen}
                onSubtitle={() => void window.songloft.subtitle.setOpen(!subtitleWinOpen)}
                liked={authed ? liked : undefined}
                onLike={authed ? onLike : undefined}
                onCast={() => {
                  /*
                   * 迷你形态投送钮 = 开关（用户定稿）：开着就关（第二次按取消）；
                   * 关着先收队列再开（互斥，反向在 toggleMiniQueue）。
                   * 主形态投送钮保持「永远打开框」的既定语义（框里切出口）。
                   */
                  if (dlnaDialogOpen) {
                    closeDlnaDialog()
                    return
                  }
                  setMiniQueueOpen(false)
                  openDlnaDialog()
                }}
              />
              {miniQueueOpen ? (
                <QueuePanel
                  rows={miniRows}
                  onClose={toggleMiniQueue}
                  onRowClick={onPlayIdx}
                  onRemove={onRemoveIdx}
                />
              ) : null}
              {dlnaDialogOpen ? (
                /*
                 * DLNA 框在迷你形态：内联面板（用户定稿）——像队列浮层一样排在迷你条
                 * 正下方，无蒙版无投影。它自身就是舞台内容，RO 量到舞台变高后经
                 * setMiniFormLayout 把窗口撑过来装下它，关框窗口自动缩回条块高度
                 * （与队列开合同一条链）。主形态仍是蒙版居中模态（form-main 里的
                 * <DlnaDialog />，两个实例共享同一份 dlna store）。
                 */
                <DlnaDialog inline />
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Toast 宿主（顶部居中、标题栏下方）：迷你形态不挂 —— 迷你条整窗 320px 宽，toast 会盖满它 */}
      {windowForm !== 'mini' ? <ToastHost /> : null}
      {/* 全局「新建歌单」弹窗（侧栏加号 / 首页入口触发） */}
      {windowForm !== 'mini' ? <PlaylistCreateHost onOpenPlaylist={openPlaylist} /> : null}
      {/* 上次下载好的安装包：启动时问一句要不要装。迷你形态不挂（整窗 320px，弹窗会盖满） */}
      {windowForm !== 'mini' ? <PendingUpdateModal /> : null}
    </>
  )
}
