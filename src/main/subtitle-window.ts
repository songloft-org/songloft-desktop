/**
 * 桌面歌词窗：**独立的一个 BrowserWindow**，把歌词浮在桌面上。
 *
 * ★ 为什么是独立窗口：桌面歌词的意义就在「跨应用」—— 音乐在后台放、人在干别的，
 *   歌词要一直浮在屏幕上。主窗口里的任何一块 overlay 都做不到这一点（窗口被遮挡它就被遮挡），
 *   只有独立窗口 + 置顶才有「桌面歌词」的语义。
 *
 * ★ 它是**纯显示**窗口（见 @shared/window-role 的 subtitle 角色）：比迷你形态还轻 ——
 *   连播放状态都不持有，只收主窗口算好的**三行**歌词快照（SubtitleLyricState）画出来。
 *   不回发任何命令：歌词窗上没有能触发播放动作的东西，凭空加通道等于多一份要维护的语义。
 *   于是主进程在这里只做「转发 + 窗口几何」，一个歌词状态都不持有。
 *
 * ★ 几何（尺寸渲染层量好报上来）为什么在主进程：窗口尺寸只有这里改得动，屏幕工作区的
 *   钳制也只有这里做得到。渲染层只报 SubtitleLayout（字号变化 / 设置面板开合都会改变所需尺寸）。
 */

import { BrowserWindow, screen, shell } from 'electron'
import { join } from 'node:path'

import {
  IPC,
  SUBTITLE_WIDTH,
  type SubtitleLayout,
  type SubtitleLyricState,
  type SubtitleMenuRoom,
  type SubtitleWindowBounds
} from '@shared/ipc'
import { hashForRole } from '@shared/window-role'
import { loadAppIcon } from './app-icon'
import { usesNativeWayland } from './wayland'
import { DEV_SERVER_URL } from './windows'

/** 歌词窗与屏幕边缘留的缝（默认摆在屏幕底部居中） */
const MARGIN = 16

/**
 * 渲染层报来第一份布局之前的**初始**窗口高度。
 *
 * 只在开窗那一瞬间用（马上就会被渲染层的布局报告覆盖）：按「标题栏 + 三行 28px 歌词 +
 * 阴影边距」估的一档。估得差不多的意义只是首帧不至于闪一个夸张的尺寸。
 */
const INITIAL_HEIGHT = 200

/**
 * ready 之后等这么久还没等到第一份快照，就先把窗口显示出来。
 * 正常路上永远不会被用到（页面就绪信号先到）。
 */
const SHOW_FALLBACK_MS = 1500

/** 「渲染层迟迟不报 ready」时的兜底时限 */
const LOAD_FALLBACK_MS = 8000

/** move 停摆这么久就开始怀疑拖动结束（合成器的拖动没有明确的结束事件可听） */
const DRAG_SETTLE_MS = 300

/**
 * applyBounds（编程改尺寸）之后的 move 抑制窗。
 *
 * ★ Wayland 上 setResizable 切换 / setBounds 会触发合成器重新 configure，带来
 *   **程序性 move 回声**——它不是用户在拖窗！而拖动信号的设计是「move 停摆且未
 *   聚焦就保持挂起」（真实拖动全程失焦，#34967）。字幕窗是挂件，播放时用户几乎
 *   总在别的窗口里（它未聚焦），一次回声 move 就能把 dragging 永久点亮 → 标题栏
 *   永远不隐藏（「背景超时自动透明失效」的根因）。歌词每换一行、菜单开合都会跑
 *   applyBounds，回声是常态而非例外，必须掐掉。
 *   真实拖动的 move 不受影响：拖标题栏期间窗口尺寸不变、applyBounds 不跑，不会
 *   落进抑制窗；拖宽手柄期间 applyBounds 连续跑、move 被持续抑制，但那时指针
 *   事件正常流动、渲染层 hovered 一票常显，轮不到 dragging 兜底。
 */
const PROGRAMMATIC_MOVE_QUIET_MS = 600

export interface SubtitleWindowBridge {
  /** 歌词窗开 / 关了：告诉主窗口（按钮高亮、要不要继续推快照都看它） */
  onOpenChanged: (open: boolean) => void
  /** 歌词窗在要快照：转问主窗口 */
  onRequestSnapshot: () => void
}

let bridge: SubtitleWindowBridge | null = null
let subtitleWindow: BrowserWindow | null = null

/**
 * 歌词窗那边的界面挂好没有（它 invoke 过 ready）。
 *
 * 与迷你窗同一条理由：只有这时候推过去的快照才会被接住，也只有这时候才谈得上
 * 「让窗口跟着第一份快照露面」。
 */
let rendererReady = false

/**
 * 歌词窗置不置顶。**默认开**：桌面歌词不浮在别的窗口上面就失去意义了。
 * 这是运行期状态（不进设置）：关掉应用再开，歌词窗新开一份、默认照旧浮着。
 */
let pinned = true

/** 「渲染层迟迟没报 ready」那个兜底定时器 */
let loadFallback: NodeJS.Timeout | null = null

/**
 * 歌词窗是否正被拖动。
 *
 * ★ 信号的生命周期 = 从第一次 move 到**重新拿回焦点**：拖动全程窗口处于失焦
 *   （Linux 上按下可拖动区即 blur、松手才 re-focus，#34967 类缺陷），所以 move
 *   停摆 DRAG_SETTLE_MS 只是「怀疑结束」，不能直接收尾 —— 挪到一半停手瞄准、
 *   极慢的微调都会停摆，但只要焦点还没回来就八成还在拖。长拖中途收尾会让渲染层
 *   走 3 秒倒计时把标题栏藏掉（「拖久了标题栏消失」的根因）。
 *   焦点回来（松手 re-focus，或用户点回来）是拖动结束的确定信号。
 *   代价：极少数情况下拖完焦点没回来（合成器行为差异），拖动信号会一直挂着、
 *   标题栏常显 —— 下次这窗拿到焦点（focus 监听）即自愈，无害。
 */
let dragging = false
let dragSettleTimer: NodeJS.Timeout | null = null
/** 这一刻之前到来的 move 一律当作 applyBounds 的程序性回声，不点亮拖动信号 */
let programmaticMovesUntil = 0

/** 拖动状态变化时推给歌词窗（只在变化时推 —— move 事件本身每挪一像素都来） */
function setDragging(next: boolean): void {
  if (dragging === next) return
  dragging = next
  sendToSubtitleWindow(IPC.onSubtitleDragging, next)
}

/**
 * move 停摆后的收尾：**焦点已回来才算拖动结束**。停摆时焦点还没回来就保持
 * 拖动信号（还在拖 / 挪到一半停手），下一次 move 会重排本定时器，松手后的
 * re-focus 会来收尾（见 focus 监听）。
 */
function scheduleDragSettle(win: BrowserWindow): void {
  if (dragSettleTimer) clearTimeout(dragSettleTimer)
  dragSettleTimer = setTimeout(() => {
    dragSettleTimer = null
    if (win.isDestroyed() || win.isFocused()) setDragging(false)
  }, DRAG_SETTLE_MS)
}

function clearLoadFallback(): void {
  if (!loadFallback) return
  clearTimeout(loadFallback)
  loadFallback = null
}

/** 歌词窗开着没有（主窗口那颗按钮的高亮、推送的开关都看它） */
export function isSubtitleWindowOpen(): boolean {
  return Boolean(subtitleWindow && !subtitleWindow.isDestroyed())
}

/**
 * 当前的锚定模式：`'top'` = 顶边不动（默认，只向下长），`'bottom'` = 底边不动（向上长）。
 *
 * ★ 为什么必须记在模块里、而不能只看这一帧的 `layout.anchor`：**关菜单那一次**上报的
 *   已经是 `'top'`（菜单卸载，舞台回到卡片高度），可窗口此刻还停在「向上长过」的形态
 *   里 —— 只按新值算就会保持那个已经上移的顶边，整条字幕被顶上去一个菜单高度。
 *   于是 y 的算法要同时看「上一次」与「这一次」（applyBounds 的 keepBottom）。
 * ★ 每次开窗 / 关窗都归零，别让上一次窗口的锚定模式漏到下一次。
 */
let anchorMode: 'top' | 'bottom' = 'top'

/**
 * 摆一次窗口尺寸 —— 渲染层量好报上来的那份。返回**实际采纳**的矩形：渲染层拿它做上翻
 * 的握手（窗口真的长上去了才让菜单露面，见 SubtitleApp 的 menuPlaced）。
 *
 * ★ 摆完之后窗口是**固定尺寸**的（min = max），整套三步顺序与形态窗的
 *   applyBounds 完全一样：先松下限 → 摆上限 → 摆尺寸再收下限。歌词窗是浮在桌面上的
 *   挂件，被平铺 / 贴边拉伸都不成立。
 * ★ 纵向：默认顶边不动（字号变大、面板向下展开都只让窗口**向下**长，用户把它拖到哪儿
 *   就一直在那儿）；`anchor='bottom'` 时改成**底边钉住、向上长** —— 设置菜单上翻用它，
 *   字幕卡片贴在窗口底部，于是卡片的屏幕位置一动不动。
 * ★ 横向照旧：宽度没有配置上限（能拖到屏幕宽），宽到右缘要出屏时把左缘推回工作区内 ——
 *   否则宽度手柄会跑到窗口（= 屏幕）外面，鼠标再也抓不回来。
 */
function applyBounds(layout: SubtitleLayout): SubtitleWindowBounds | null {
  const win = subtitleWindow
  if (!win || win.isDestroyed()) return null

  const width = Math.max(160, Math.round(layout.width))
  const height = Math.max(60, Math.round(layout.height))
  const anchor: 'top' | 'bottom' = layout.anchor === 'bottom' ? 'bottom' : 'top'

  const prev = win.getBounds()
  const { workArea } = screen.getDisplayNearestPoint({ x: prev.x, y: prev.y })
  // 工作区兜底：字号开到最大 / 面板展开时窗口不该比屏幕还大
  const targetW = Math.min(width, workArea.width)
  let targetH = Math.min(height, workArea.height)
  /*
   * 纵向定位：keepBottom 时窗口底边钉住，高度差全吃到顶边上。
   * ★ 只钳「向上」这一侧（不许把窗口顶推出工作区顶）—— 空间不够时宁可让窗口矮一点
   *   （菜单顶部被裁，渲染层那边本来就会先按可用空间钳高），也不许把卡片挤下去：
   *   「卡片不动」是这条路的硬要求。
   * ★ 向下长这一侧**刻意不钳**：老实现本来就不钳，而且原生 Wayland 下 getPosition
   *   只是缓存值 —— 在这里钳它等于改掉渲染层算 cap 的依据，「Wayland 行为不变」就没了。
   */
  const keepBottom = anchorMode === 'bottom' || anchor === 'bottom'
  let y = prev.y
  if (keepBottom) {
    const bottom = prev.y + prev.height
    const roomAbove = bottom - workArea.y
    if (targetH > roomAbove) targetH = Math.max(60, roomAbove)
    y = Math.max(workArea.y, bottom - targetH)
  }
  /*
   * 横向夹进工作区：宽度可以拖到屏幕宽（用户明说不要上限），而窗口左缘原本不动 ——
   * 宽度一变大右缘就出屏，右缘那颗宽度手柄跟着跑到屏幕外，鼠标再也抓不回来。
   * 宽度不超工作区时这一步是恒等变换（prev.x 本来就在该区间内）。
   */
  const x = Math.max(workArea.x, Math.min(prev.x, workArea.x + workArea.width - targetW))

  /* 平时 resizable:false（xdg_toplevel min=max 写死，合成器不提供边缘缩放 ——
     见构造注），编程改尺寸在这份「写死」下会被 WM 挡回去（形态窗踩过的
     老坑），所以摆窗的瞬间临时放开、摆完立刻收回。三步顺序（松下限 → 摆上限 →
     摆尺寸再收下限）不变。
     ★ 开头先立 move 抑制窗：setResizable 切换 / setBounds 引来的合成器 configure
     回声（程序性 move）在 PROGRAMMATIC_MOVE_QUIET_MS 内不点亮拖动信号 ——
     见 PROGRAMMATIC_MOVE_QUIET_MS 注。上翻还要改 y，回声更密，这条抑制窗更要紧。 */
  programmaticMovesUntil = Date.now() + PROGRAMMATIC_MOVE_QUIET_MS
  win.setResizable(true)
  win.setMinimumSize(1, 1)
  win.setMaximumSize(targetW, targetH)
  win.setBounds({ x, y, width: targetW, height: targetH })
  win.setMinimumSize(targetW, targetH)
  win.setResizable(false)

  anchorMode = anchor
  return { x, y, width: targetW, height: targetH }
}

/**
 * 歌词窗那份「置顶」。
 *
 * 与迷你形态那份（按设置落置顶）不同源：这里只有**运行期的一个布尔量** ——
 * 桌面歌词的置顶是它存在的意义，默认开；不想浮着的人在歌词窗标题栏上自己关。
 * macOS 上同样多两条：跨所有空间 + 全屏之上。
 */
function applySubtitleOnTop(): void {
  const win = subtitleWindow
  if (!win || win.isDestroyed()) return

  win.setAlwaysOnTop(pinned, 'floating')
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(pinned, { visibleOnFullScreen: pinned })
  }
}

/**
 * 切换置顶（歌词窗标题栏那颗图钉）。返回切换后的状态，并推给歌词窗 ——
 * 重载后的歌词窗不知道自己此刻浮不浮着，靠这条推送对齐。
 */
export function toggleSubtitlePin(): boolean {
  pinned = !pinned
  applySubtitleOnTop()
  sendToSubtitleWindow(IPC.onSubtitlePin, pinned)
  return pinned
}

/**
 * 开一个歌词窗。
 *
 * ★ 位置默认落在**屏幕底部居中**：桌面歌词的惯例位置（卡拉 OK 那一套），也远离通常摆在
 *   右上角的迷你条 —— 两个浮窗同时开也不叠。渲染层报来真实尺寸后窗口只会向下长，
 *   摆在下半屏才不会顶出屏幕。（Wayland 下合成器会自己决定位置，setBounds 可能被忽略。）
 * ★ show:false + ready 之后再显示：新渲染进程要把设置读回来才知道长什么样，
 *   先显示就会闪一下没样子的底 —— 与主窗口 / 迷你窗同一条理由。
 */
export function openSubtitleWindow(): void {
  if (isSubtitleWindowOpen()) {
    // 已经开着：再点一次是「把它唤回来」（可能被压在别的窗口下面）
    showSubtitleWindow()
    return
  }
  rendererReady = false
  // 新窗口从「顶边不动」起步（上一扇窗关掉时可能停在上翻形态，别把锚定模式带过来）
  anchorMode = 'top'

  const { workArea } = screen.getPrimaryDisplay()
  /*
   * 窗口矩形 = 可见面（迷你窗那圈透明边距是它自己版式的遗留，歌词窗不走那套）：
   * 宽度就是 SUBTITLE_WIDTH，没有额外余量。★ 阴影不是交给系统的 —— 见下面
   * hasShadow: false，Wayland 的 GTK 装饰阴影与扩展缩放边界是一个包，要关一起关。
   */
  const width = SUBTITLE_WIDTH
  const win = new BrowserWindow({
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + workArea.height - INITIAL_HEIGHT - MARGIN,
    width,
    height: INITIAL_HEIGHT,
    minWidth: width,
    minHeight: INITIAL_HEIGHT,
    icon: loadAppIcon() ?? undefined,
    frame: false,
    // 与主窗口 / 迷你窗同一套：透明窗口 + 自绘界面（桌面从歌词底下透过来）
    transparent: true,
    backgroundColor: '#00000000',
    show: false,
    /*
     * hasShadow: false —— 必须关。官方文档（Custom Window Styles → Frameless
     * windows）原文：Wayland(Linux) 上无边框窗口默认带 **GTK 阴影 + 扩展缩放
     * 边界（extended resize boundaries）**，要完全无边框就得 hasShadow: false。
     * 装饰层的缩放边界套在整圈窗口上：①顶 / 底 / 左 / 右缘出现**原生缩放光标**
     * （用户看到「悬停上 / 下边缘变成可缩放光标」）；②边缘按下被装饰层抢先当
     * 缩放手势、到不了网页 —— 右缘自绘宽度手柄就死在这一层上（宽度拖不动）。
     * 代价：Wayland 下窗口不再有系统投影（挂件贴桌更「平」）；CSS 阴影会被
     * 窗口边缘裁掉（窗口 = 可见面），要补偿就得走迷你窗那圈透明边距的路。
     */
    hasShadow: false,
    /*
     * skipTaskbar: 挂件不该在任务栏里再占一格。★ 但这只在 Windows / macOS 上生效 ——
     * Electron 20 起把 skipTaskbar 在整个 Linux 上移除了（X11 实现删除，Wayland 协议
     * 根本没有对应概念，GNOME 的绕法需要开 unsafe mode，见 electron PR #33226）。
     * 所以 Linux 下任务栏 / dash-to-panel 悬停预览仍会出现这个窗口的缩略图（与主窗口
     * 分列两格），这是平台限制，应用侧无解 —— 与 index.ts collapseWindow 注释里记的
     * 「最小化窗口出现在 Alt-Tab」是同一个根。别再尝试用 parent/type='toolbar' 绕：
     * 前者在 Wayland 上 mutter 不把它当 attached dialog、后者只在 X11 有意义。
     */
    skipTaskbar: true,
    /*
     * resizable: true 起步（构造期的 setBounds 要它），**窗口一建好立刻
     * setResizable(false)**（见下面创建完的第一条语句与 applyBounds 注）：
     * ★ 为什么平时必须 false —— Wayland 的合成器（mutter / libdecor）对
     *   resizable 窗口在整圈窗口边缘提供**原生缩放命中区**：上下缘出现系统
     *   缩放光标、边缘按下被合成器抢当缩放手势、到不了网页 —— 右缘自绘的
     *   宽度手柄就死在这一层上（hasShadow:false 挡不住它，实测无效）。
     *   false 之后 xdg_toplevel 的 min=max 写死、合成器不再提供缩放交互，
     *   边缘事件全部归网页。编程改尺寸走 applyBounds 的临时放开，见下。
     * maximizable / fullscreenable 关死：桌面歌词没有这两个语义。
     */
    resizable: true,
    maximizable: false,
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

  subtitleWindow = win

  /*
   * 建好立刻收回缩放能力（平时 resizable:false，理由见上面构造注）：构造期那句
   * resizable:true 只服务构造参数自带的初始摆位。false 之后合成器不再提供整圈
   * 边缘的缩放命中区 —— 上下缘不再出现系统缩放光标、边缘事件全部归网页（右缘
   * 自绘宽度手柄才收得到事件）；此后每次改尺寸都走 applyBounds 的临时放开。
   */
  win.setResizable(false)

  // 与主窗口同一条导航围栏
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
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error(`[subtitle] 渲染进程退出：${details.reason}（exitCode=${details.exitCode}）`)
    if (details.reason === 'clean-exit') return
    if (!win.isDestroyed()) win.webContents.reload()
  })
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3) return
    console.error(`[subtitle] 页面加载失败：${errorDescription}（${errorCode}）${validatedURL}`)
  })

  /*
   * 拖动中信号：按下可拖动区拖窗的那一刻窗口会先失焦（Linux 上 Electron #34967
   * 类缺陷），合成器接管拖动期间指针事件完全断流 —— 渲染层无法靠鼠标事件把标题
   * 栏按住。move 连续到来即拖动中；停摆 DRAG_SETTLE_MS 只是「怀疑结束」，真正
   * 收尾要等焦点回来（scheduleDragSettle / dragging 注）—— 长拖中途停手瞄准时
   * 标题栏不消失。applyBounds 的程序性 move 回声在抑制窗内直接丢弃（见
   * PROGRAMMATIC_MOVE_QUIET_MS 注）—— 字幕窗未聚焦是常态，回声不掐就会把
   * dragging 永久点亮、标题栏再也不会自动隐藏。
   */
  win.on('move', () => {
    if (!rendererReady) return
    if (Date.now() < programmaticMovesUntil) return
    setDragging(true)
    scheduleDragSettle(win)
  })

  // 拿回焦点 = 拖动结束的确定信号（松手 re-focus，或用户自己点回来）：立即收尾、
  // 不等停摆定时器。也兜住「停摆已到但焦点还没回来」的挂起态（见 dragging 注）。
  win.on('focus', () => {
    if (dragSettleTimer) {
      clearTimeout(dragSettleTimer)
      dragSettleTimer = null
    }
    setDragging(false)
  })

  win.on('closed', () => {
    if (subtitleWindow === win) subtitleWindow = null
    rendererReady = false
    anchorMode = 'top'
    if (dragSettleTimer) {
      clearTimeout(dragSettleTimer)
      dragSettleTimer = null
    }
    dragging = false
    clearLoadFallback()
    bridge?.onOpenChanged(false)
  })

  applySubtitleOnTop()

  /*
   * 最大化 / 全屏彻底禁用：歌词窗是浮在桌面上的挂件，铺满屏幕毫无意义。
   * 构造时已 maximizable / fullscreenable 关死（双击拖拽区、双击标题栏的行为
   * 由 Chromium 按窗口能力判定，关死就不会放大）；这里再把事件兜住 —— 万一
   * WM 手势或后续 Chromium 行为变化把窗口最大化 / 全屏了，立刻还原。字幕
   * 永远不该铺满屏幕。
   */
  win.on('maximize', () => {
    if (!win.isDestroyed()) win.unmaximize()
  })
  win.on('enter-full-screen', () => {
    if (!win.isDestroyed()) win.setFullScreen(false)
  })

  /*
   * 界面靠 hash 分流（见 renderer/src/main.tsx）：同一个入口文件，歌词窗取自己那一段。
   * 与迷你窗共用全部样式与组件，不另做 html 入口。
   */
  const hash = hashForRole('subtitle')
  if (DEV_SERVER_URL) {
    void win.loadURL(`${DEV_SERVER_URL}#${hash}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { hash })
  }

  bridge?.onOpenChanged(true)

  // 兜底：渲染层要是压根没报 ready，窗口会一直停在 show:false 上 —— 到点无论如何先亮出来
  clearLoadFallback()
  loadFallback = setTimeout(() => {
    loadFallback = null
    showSubtitleWindow()
  }, LOAD_FALLBACK_MS)
}

/** 关掉歌词窗（标题栏那颗 ×、或主窗口那颗按钮再点一次） */
export function closeSubtitleWindow(): void {
  const win = subtitleWindow
  if (!win || win.isDestroyed()) return
  win.close()
}

/** 主窗口那颗按钮：开 / 关 */
export function setSubtitleWindowOpen(open: boolean): void {
  if (open) openSubtitleWindow()
  else closeSubtitleWindow()
}

/** 让歌词窗露面（第一份快照到了，或兜底到点） */
export function showSubtitleWindow(): void {
  const win = subtitleWindow
  if (!win || win.isDestroyed() || win.isVisible()) return
  win.show()
}

/** 给歌词窗发一条消息 */
export function sendToSubtitleWindow(channel: string, payload: unknown): void {
  const win = subtitleWindow
  if (!win || win.isDestroyed()) return
  win.webContents.send(channel, payload)
}

/**
 * 把主窗口推来的歌词快照转给歌词窗。
 *
 * 第一份快照顺带把窗口显示出来（与 sendMiniSnapshot 同一条理由）：用户看到的第一帧
 * 就是带歌词的，而不是先闪一下占位再换过来。
 */
export function sendSubtitleState(state: SubtitleLyricState): void {
  sendToSubtitleWindow(IPC.onSubtitleState, state)
  if (rendererReady) showSubtitleWindow()
}

/** 歌词窗报来的布局 —— 从 index.ts 的 IPC 里转过来；把实际采纳的矩形回给渲染层 */
export function handleSubtitleLayout(layout: SubtitleLayout): SubtitleWindowBounds | null {
  return applyBounds(layout)
}

/**
 * 设置菜单的**两侧**空间：窗口顶到工作区底 / 窗口顶到工作区顶（DIP），外加「这个平台
 * 能不能编程改窗口位置」（原生 Wayland 不能）。
 *
 * 判定依据：菜单顶在窗口内是固定几何，够不够只差「窗口这一侧还有多少屏幕」；向上展开
 * 还要知道窗口上方还剩多少 —— 那是窗口上移能让出的极限。屏幕工作区与平台身份只有主进程
 * 拿得到/认得准，渲染层不重复判断。
 *
 * ★ 两个数**只是最佳近似**：原生 Wayland 下窗口实际位置只有合成器知道（getPosition
 *   返回最后一次 SetBounds 的缓存值 —— 拖动后失真，本项目在悬浮轮询上验证过，见
 *   SubtitleApp 文件头）；默认摆放（底部居中）与未拖动时是准的。
 * ★ 巧合而非漏判：上翻只在 `canReposition === true` 的分支里用这两个数，而那种平台
 *   （X11 / Windows / macOS）的 getPosition 是真的 —— 幽灵值恰好只落在不支持上翻的
 *   那一侧，判错的代价由渲染层的钳高滚动兜底（菜单永远可滚到、不会被裁）。
 */
export function getSubtitleMenuRoom(): SubtitleMenuRoom {
  const win = subtitleWindow
  if (!win || win.isDestroyed()) return { below: 0, above: 0, canReposition: false }
  const [x, y] = win.getPosition()
  const { workArea } = screen.getDisplayNearestPoint({ x, y })
  return {
    below: Math.max(0, workArea.y + workArea.height - y),
    above: Math.max(0, y - workArea.y),
    canReposition: !usesNativeWayland()
  }
}

/**
 * 歌词窗的界面就绪了：推一份置顶状态对齐（重载后它不知道自己浮不浮着），
 * 再向主窗口要一份快照，然后等快照到了露面（兜底 1.5 秒）。
 */
export function handleSubtitleReady(): void {
  const win = subtitleWindow
  if (!win || win.isDestroyed()) return
  clearLoadFallback()
  rendererReady = true
  sendToSubtitleWindow(IPC.onSubtitlePin, pinned)
  bridge?.onRequestSnapshot()

  setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) win.show()
  }, SHOW_FALLBACK_MS)
}

/** subtitle-window 的接线。index.ts 在 ready 时调一次（与其他模块的接线同一条路）。 */
export function installSubtitleWindow(handlers: SubtitleWindowBridge): void {
  bridge = handlers
}

/** 应用退出前清引用（避免销毁过程中的事件再往一个死窗口上写） */
export function disposeSubtitleWindow(): void {
  clearLoadFallback()
  if (dragSettleTimer) {
    clearTimeout(dragSettleTimer)
    dragSettleTimer = null
  }
  dragging = false
  anchorMode = 'top'
  bridge = null
  subtitleWindow = null
}
