/**
 * 迷你播放器窗口：**独立的一个 BrowserWindow**，不是主窗口缩小出来的形态。
 *
 * ★ 为什么是独立窗口（这是与以前最大的不同）：
 *   迷你条要的是「挂在屏幕一角、主界面该干嘛干嘛」—— 而「把主窗口缩成 380×64」做不到这一点：
 *   主窗口一缩，里面的列表、扩展 webview、正在出声的页面全都被迫按 380px 重排一次，
 *   用户想同时看曲库与迷你条更是无从谈起。独立窗口之后，两边各是一棵独立的界面树。
 *
 * ★★ 同一个窗口有两种**身份**（由渲染层的 hash 定，见 @shared/window-role）：
 *     · 跟随者（`#mini`）—— 普通会话里的一条播放条：主窗口在旁边持着播放，它只显示镜像，
 *       把遥控命令发回主窗口执行；
 *     · 宿主（`#mini-host`）—— **本地文件会话**：双击音频文件起的那一趟里没有主窗口，
 *       这一窗自己就是播放器（见 main/index.ts 的 localOnly）。
 *   两种身份下，本文件做的事完全一样（开窗、算几何、转发），所以只有加载地址那一处分岔。
 *
 * ★ 代价是**状态要过桥**（跟随者那一侧才有这座桥）：两个渲染层之间没有直接通道，而播放的
 *   事实源在主窗口那边（音频元素、队列、歌词都在它手里，见 renderer/state/usePlayer）。所以：
 *     · 主窗口把「播放状态快照」推给主进程 → 主进程转给迷你窗；
 *     · 迷你窗把「遥控命令」发给主进程 → 主进程转给主窗口执行。
 *   本文件只做**转发与窗口几何**，一个播放状态都不持有（谁也别在这里缓存播放数据：
 *   两份状态迟早不一致，而「迷你条显示的与在放的不是同一首歌」是最难查的那种不一致）。
 *   宿主那一侧不走这座桥：它自己就是那份状态，快照与命令都无处可去（也不必去）。
 *
 * ★ 几何（宽度固定、高度按布局算）为什么在主进程：面板高度是用户拖出来的（渲染层知道），
 *   但「真窗口有多高」只能在这里改；而且屏幕工作区的钳制也只有这里做得到。
 *   渲染层只报布局（MiniWindowLayout），算尺寸是这里的事。
 */

import { BrowserWindow, screen, shell } from 'electron'
import { join } from 'node:path'

import {
  IPC,
  MINI_BAR_HEIGHT,
  MINI_MENU_HEIGHT,
  MINI_PANEL_MIN_HEIGHT,
  MINI_SHADOW_EDGE,
  MINI_WINDOW_WIDTH,
  type MiniCommand,
  type MiniPlayerSnapshot,
  type MiniWindowLayout
} from '@shared/ipc'
import { hashForRole, type WindowRole } from '@shared/window-role'
import { loadAppIcon } from './app-icon'
import type { ConfigStore } from './store'
import { DEV_SERVER_URL } from './windows'

/** 迷你窗与屏幕边缘留的缝（默认摆在工作区右上角） */
const MARGIN = 16

/**
 * ready 之后等这么久还没等到第一份状态，就先把窗口显示出来（见 handleMiniReady）。
 * 取值只是「比一次 IPC 来回长得多、又短到用户察觉不到」—— 正常路上它永远不会被用到。
 */
const SHOW_FALLBACK_MS = 1500

/**
 * 「渲染层迟迟不报 ready」的兜底时限（见 openMiniWindow 末尾那一段）。
 *
 * 比 SHOW_FALLBACK_MS 宽得多：那条管的是「ready 报到了、状态还没来」这一小段时间差，
 * 而这条管的是**页面压根没加载起来**（加载失败、渲染进程起来就崩）—— 真出错时也要给
 * 重载与慢机器留够时间，否则每次开机都先亮一下空窗。
 */
const LOAD_FALLBACK_MS = 8000

/** 迷你窗的两种身份（见 @shared/window-role 的 WindowRole） */
type MiniRole = Extract<WindowRole, 'mini' | 'mini-host'>

export interface MiniWindowBridge {
  /** 迷你窗开 / 关了：告诉主窗口（按钮高亮、要不要继续推状态都看它） */
  onOpenChanged: (open: boolean) => void
  /** 迷你窗在要状态：转问主窗口 */
  onRequestSnapshot: () => void
  /** 迷你窗发来的遥控命令：转给主窗口执行 */
  onCommand: (command: MiniCommand) => void
}

let store: ConfigStore | null = null
let bridge: MiniWindowBridge | null = null
let miniWindow: BrowserWindow | null = null

/**
 * 迷你窗那边的界面挂好没有（它 invoke 过 ready）。
 *
 * 只有这时候推过去的状态才会被接住（订阅是它挂载后装的），也只有这时候才谈得上「让窗口
 * 跟着第一份状态露面」—— 早于此的推送落在还没有听众的一页上，用它去触发 show 只会让窗口
 * 先空着出现（见 sendMiniSnapshot / handleMiniReady）。
 */
let rendererReady = false

/** 「渲染层迟迟没报 ready」那个兜底定时器（见 LOAD_FALLBACK_MS） */
let loadFallback: NodeJS.Timeout | null = null

function clearLoadFallback(): void {
  if (!loadFallback) return
  clearTimeout(loadFallback)
  loadFallback = null
}

/** 迷你窗口开着没有（主窗口那颗按钮的高亮、推送的开关都看它） */
export function isMiniWindowOpen(): boolean {
  return Boolean(miniWindow && !miniWindow.isDestroyed())
}

/**
 * 摆一次窗口尺寸。
 *
 * 高度 = 播放条 + （展开时的）面板，另有一档给菜单：
 *   · 播放条那一档是死的（MINI_BAR_HEIGHT）；
 *   · 面板高度由用户拖出来（下限 MINI_PANEL_MIN_HEIGHT 兜住）；
 *   · 菜单开着而面板没展开时，临时加高到 MINI_MENU_HEIGHT —— 菜单是页面里的 DOM，64px 的
 *     窗口画不下它（见 shared/ipc.ts 的常量说明）。面板展开的那一档本来就比它高，取大者即可。
 * ★★ 这几样之外的**余量**不属于任何人：窗口若比这个和高（系统事件把窗口拉成半屏 / 全屏、
 *   或窗口管理器自作主张），多出来的部分全落在`.mini-slack` 那块透明容器里 —— 播放条与面板
 *   的尺寸一个像素都不跟着变（见 components.css 的 .mini-player）。以前没有那块容器时，
 *   窗口一变高，面板那一行就会被拉长。
 *
 * 面板收起也要缩回去，所以不展开时同样走这条路。
 * 位置不动 —— 窗只会**向下**长，用户把它拖到哪儿就一直在那儿。
 *
 * ★★ 摆完之后窗口是**固定尺寸**的（min = max = 当前这一档），这是刻意的：窗口管理器只会去
 *   改「可调整尺寸」的窗口 —— GNOME 的 Super+←/→ 平铺、拖到屏幕边缘的贴边 / 最大化都要求
 *   这一点。迷你条是挂在屏幕角上的挂件，被平铺或贴边拉伸都不成立。于是每摆一次尺寸就把
 *   这两个提示重设一遍，而那三步的**顺序不能换**：
 *     1. 先把**下限**松开（收缩时 min 若还卡在旧高度上，第 3 步的 setBounds 会被按回去）；
 *     2. 再把**上限**放到目标值（长大时同理，max 还卡在旧高度上就长不动）；
 *     3. 摆尺寸，最后把 min 收到目标值 —— 这一步才让窗口重新变成「不可调整尺寸」。
 *   ⚠ 所以**不能**改回构造时一句 `resizable: false`：那是把 min = max 一次性写死，
 *     之后从主进程改尺寸会被窗口管理器按那对提示挡回去（症状是「点了歌词，窗口不长」）。
 *     我们这套是每次现调，于是「我们自己能改」与「别人不能改」同时成立。
 */
function applyBounds(layout: MiniWindowLayout): void {
  const win = miniWindow
  if (!win || win.isDestroyed()) return

  const panel = Math.max(MINI_PANEL_MIN_HEIGHT, Math.round(layout.panelHeight))
  const bar = MINI_BAR_HEIGHT + (layout.expanded ? panel : 0)
  /* 上下各留一圈给窗口阴影（渲染层那边由 #root 的 padding 让出来，见 base.css） */
  const pad = MINI_SHADOW_EDGE * 2
  /* 菜单那一档：菜单画在条下方那片（.mini-slack 让出来的）地方，见 applyBounds 上面那段 */
  const height = layout.menu ? Math.max(bar + pad, MINI_MENU_HEIGHT) : bar + pad

  const [x, y] = win.getPosition()
  const { workArea } = screen.getDisplayNearestPoint({ x, y })
  // 工作区兜底：面板拖到比屏幕还高时窗口不该比屏幕还高
  const maxHeight = Math.max(MINI_BAR_HEIGHT + pad, workArea.height - MARGIN)
  const target = Math.min(height, maxHeight)

  win.setMinimumSize(MINI_WINDOW_WIDTH, MINI_BAR_HEIGHT + pad)
  win.setMaximumSize(MINI_WINDOW_WIDTH, target)
  win.setBounds({ x, y, width: MINI_WINDOW_WIDTH, height: target })
  win.setMinimumSize(MINI_WINDOW_WIDTH, target)
}

/**
 * 迷你窗那份「置顶」。
 *
 * 与主窗口那份（windows.ts）**各读各的设置、互不影响**：主窗口的置顶是为了不被别的窗口
 * 压住，迷你条的置顶是它存在的意义（浮在屏幕一角、停在别的东西旁边）。
 * macOS 上还多两条：跨所有空间 + 全屏之上 —— 用户切空间或别人进全屏时，这条都该还在。
 */
export function applyMiniWindowOnTop(): void {
  const win = miniWindow
  if (!win || win.isDestroyed()) return

  const on = store?.getSettings().miniAlwaysOnTop ?? true
  win.setAlwaysOnTop(on, 'floating')
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(on, { visibleOnFullScreen: on })
  }
}

/**
 * 开一个迷你窗。
 *
 * ★ 位置默认落在**工作区右上角**：不是偏好问题，而是几何决定的 —— 播放条在上、面板在它
 *   下方，窗口只会**向下**长（见 applyBounds）。摆在下半屏的话，一开歌词就顶到屏幕外面去了。
 *   （Wayland 下合成器会自己决定位置，setBounds 可能被忽略，这一条也就落不了地。）
 * ★ show: false + 渲染层 ready() 之后再显示：迷你窗是新渲染进程，设置（主题/主题色）
 *   要读回来才知道长什么样，先显示就会闪一下深色底 —— 与主窗口那条 ready-to-show 同一个理由。
 * ★ skipTaskbar: 它是挂在屏幕角上的挂件，不该在任务栏里再占一格（主窗口那格管着整个应用）。
 *   从屏幕上看不见它时要靠托盘唤回主界面 —— 那条路本来就有。
 */
export function openMiniWindow(role: MiniRole = 'mini'): void {
  if (isMiniWindowOpen()) {
    /*
     * 已经开着：再点一次是「把它唤回来」（可能被最小化了，或压在别的窗口下面）。
     * role 在这一路上无关紧要：窗口的身份在**加载那一刻**就定了，而且一个进程里只会有
     * 一种身份（主窗口与本地文件会话互斥，见 index.ts 的 localOnly）。
     */
    showMiniWindow()
    return
  }
  if (!store) return
  rendererReady = false

  const { workArea } = screen.getPrimaryDisplay()
  const win = new BrowserWindow({
    x: workArea.x + workArea.width - MINI_WINDOW_WIDTH - MARGIN,
    y: workArea.y + MARGIN,
    width: MINI_WINDOW_WIDTH,
    height: MINI_BAR_HEIGHT + MINI_SHADOW_EDGE * 2,
    minWidth: MINI_WINDOW_WIDTH,
    minHeight: MINI_BAR_HEIGHT + MINI_SHADOW_EDGE * 2,
    /* 宽度是死的（迷你条只有一个宽度），顺手也钉住上限；高度那一头由 applyBounds 每次现调 */
    maxWidth: MINI_WINDOW_WIDTH,
    maxHeight: MINI_BAR_HEIGHT + MINI_SHADOW_EDGE * 2,
    icon: loadAppIcon() ?? undefined,
    frame: false,
    // 与主窗口同一套：透明窗口 + 自绘界面（条/面板的底色由渲染层画，桌面能透过来）
    transparent: true,
    backgroundColor: '#00000000',
    show: false,
    skipTaskbar: true,
    /*
     * ★ `resizable: true` 是**必要的**，不是顺手开的：窗口高度由 applyBounds 反复改（展开面板、
     *   拖那根把手），而 Linux 上 `resizable: false` 会把窗口的尺寸提示设成 min = max ——
     *   之后从主进程改尺寸会被窗口管理器按那对提示挡回去，表现是「点了歌词，窗口不长」。
     * ★ 那「用户拖边缘 / 被平铺 / 被贴边拉伸」这几条怎么办：**不靠这一句**，靠 applyBounds
     *   每次摆完把 min = max = 当前档钉回去（见那里的三步）。窗口管理器只肯改「可调整尺寸」
     *   的窗口，于是 GNOME 的 Super+←/→ 与拖到屏幕边缘的贴边都不会再改它的尺寸。
     *   平铺预览 / 快捷键那一侧的具体表现（被拒绝还是只移动不缩放）得在真机上确认 ——
     *   这套环境（xvfb，没有窗口管理器）量不到。
     * ★ maximizable 关掉：它是屏幕角上的挂件，没有「最大化」这个语义。
     * ★ 最小化那一侧照旧留着（虽然条上那颗按钮已撤掉）：窗口管理器 / 托盘那一侧还能收它，
     *   而 openMiniWindow 里「已经开着就 show()」那句正是为这个准备的 —— 收起来之后，
     *   从底栏那颗按钮或托盘再点一下就回来。
     */
    resizable: true,
    maximizable: false,
    // 「全屏」是最大化的旁路（部分 WM 的平铺 / macOS 绿灯长按），一并关死
    fullscreenable: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  miniWindow = win

  // 与主窗口同一条导航围栏：任何要离开自家界面的跳转都改用系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    const isDev = DEV_SERVER_URL && url.startsWith(DEV_SERVER_URL)
    if (isDev || url.startsWith('file://')) return
    event.preventDefault()
    if (/^https?:/i.test(url)) void shell.openExternal(url)
  })

  // 渲染进程崩了就重载一次；卡死只记日志（与主窗口 attachWindowHandlers 同一个口径）
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[mini] 渲染进程退出：${details.reason}（exitCode=${details.exitCode}）`)
    if (details.reason === 'clean-exit') return
    if (!win.isDestroyed()) win.webContents.reload()
  })
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3) return
    console.error(`[mini] 页面加载失败：${errorDescription}（${errorCode}）${validatedURL}`)
  })

  /*
   * 落定时的收尾：窗口真没了就把引用清掉（延迟到达的 closed 不该抹掉后来那一个），
   * 并告诉主窗口「迷你窗关了」。
   */
  win.on('closed', () => {
    if (miniWindow === win) miniWindow = null
    rendererReady = false
    clearLoadFallback()
    bridge?.onOpenChanged(false)
  })

  applyMiniWindowOnTop()

  /*
   * 界面靠 hash 分流（见 renderer/src/main.tsx）：同一个入口文件，迷你窗取自己那一段。
   * 不另做一份 html 入口是因为几者共用全部样式与组件 —— 多一个入口就等于多一处要同步。
   * ★ 跟随者与宿主的差别**只在这一段 hash 上**（见 @shared/window-role）。
   */
  const hash = hashForRole(role)
  if (DEV_SERVER_URL) {
    void win.loadURL(`${DEV_SERVER_URL}#${hash}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { hash })
  }

  bridge?.onOpenChanged(true)

  /*
   * ★ 兜底（只在「加载失败」这条路上生效）：渲染层要是压根没报 ready，窗口会一直停在
   *   show: false 上。普通会话里那还只是「迷你条没出来，底栏那颗按钮再点一次」；
   *   而**本地文件会话里这一窗是唯一的界面** —— 藏起来就成了「双击了文件，什么都没有」，
   *   连主窗口都不存在。所以到点无论如何先亮出来：空白条至少看得见、也关得掉（关掉即退出）。
   */
  clearLoadFallback()
  loadFallback = setTimeout(() => {
    loadFallback = null
    showMiniWindow()
  }, LOAD_FALLBACK_MS)
}

/** 关掉迷你窗（点它的关闭钮、或主窗口那颗按钮再点一次） */
export function closeMiniWindow(): void {
  const win = miniWindow
  if (!win || win.isDestroyed()) return
  win.close()
}

/** 主窗口那颗按钮：开 / 关 */
export function setMiniWindowOpen(open: boolean): void {
  if (open) openMiniWindow()
  else closeMiniWindow()
}

/**
 * 让迷你窗露面。
 *
 * 两条路进来：第一份快照到了（跟随者，见 sendMiniSnapshot）；以及**宿主**那一边 ——
 * 它没有主窗口给推快照，报到 ready 之后就该直接露面（见 index.ts 的 onRequestSnapshot）。
 */
export function showMiniWindow(): void {
  const win = miniWindow
  if (!win || win.isDestroyed() || win.isVisible()) return
  win.show()
}

/**
 * 给迷你窗发一条消息。
 *
 * 主进程手上能跟它说话的地方不止转发快照一处（本地文件的摇铃、媒体命令都要送到**正在播放
 * 的那个窗口**，见 index.ts 的 sendToHost），所以开一个通用的口子，别让每处各自去拿窗口。
 */
export function sendToMiniWindow(channel: string, payload: unknown): void {
  const win = miniWindow
  if (!win || win.isDestroyed()) return
  win.webContents.send(channel, payload)
}

/**
 * 把主窗口推来的播放状态转给迷你窗（**只有跟随者那一侧会收到**）。
 *
 * ★ 第一份快照顺带**把窗口显示出来**（见 handleMiniReady 里为什么先露面）。这样用户看到的
 *   第一帧就带着歌名 / 歌词，而不是先闪一下「未在播放」再换过来。
 */
export function sendMiniSnapshot(snapshot: MiniPlayerSnapshot): void {
  sendToMiniWindow(IPC.onMiniState, snapshot)
  if (rendererReady) showMiniWindow()
}

/**
 * 迷你窗报来的布局 / 就绪信号 —— 从 index.ts 的 IPC 里转过来。
 *
 * 分成两件是因为它们的副作用完全不同：resize 只动窗口几何，ready 还要向主窗口要一份状态。
 */
export function handleMiniResize(layout: MiniWindowLayout): void {
  applyBounds(layout)
}

/**
 * 迷你窗的界面与设置都到位了：**要一份状态，然后等它到了再露面**（见 sendMiniSnapshot）。
 *
 * ★ 为什么不在这里 show：那一刻这一窗里还没有任何歌曲信息（渲染层刚挂上、状态还在路上），
 *   直接显示就是「先闪一下空的条」。让它跟着第一份快照一起出现，用户看到的第一帧就是对的。
 * ★ 兜底那 1.5 秒是必要的：主窗口要是因为什么原因没能推过来（它自己崩了、正卡在某个
 *   同步操作里），这一窗就永远不显示了 —— 而「点开迷你播放器什么都没出现、也关不掉」
 *   是最糟的失败方式。到点无论如何先让它露面，那时的空白条至少还能被关掉（底栏那颗按钮
 *   与它右上角那颗都还在）。
 */
export function handleMiniReady(): void {
  const win = miniWindow
  if (!win || win.isDestroyed()) return
  clearLoadFallback()
  rendererReady = true
  bridge?.onRequestSnapshot()

  setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) win.show()
  }, SHOW_FALLBACK_MS)
}

/** mini-window 的接线。index.ts 在 ready 时调一次（与其他模块的接线同一条路）。 */
export function installMiniWindow(config: ConfigStore, handlers: MiniWindowBridge): void {
  store = config
  bridge = handlers
}

/** 应用退出前清引用（避免销毁过程中的事件再往一个死窗口上写） */
export function disposeMiniWindow(): void {
  clearLoadFallback()
  bridge = null
  store = null
  miniWindow = null
}
