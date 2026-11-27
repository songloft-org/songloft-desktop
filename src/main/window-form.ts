import { screen } from 'electron'
import type { BrowserWindow } from 'electron'

import type { MiniWindowLayout, WindowForm } from '@shared/ipc'

import type { ConfigStore } from './store'
import { MIN_HEIGHT, MIN_WIDTH } from './windows'

/**
 * 主窗口的「形态」：完整界面 / 迷你条。
 *
 * ★ 与旧的迷你窗方案的根本区别：这里是**同一个 BrowserWindow** 换尺寸与外形，
 *   不是另开一个窗口再靠 IPC 镜像状态。于是——
 *   · 播放状态天然连续：渲染进程、React 树、`<audio>` 单例、模块级 store 全都没被动过；
 *   · 不需要快照桥：没有第二个渲染层，也就不存在两份状态漂移的问题。
 *
 * ★ 尺寸口径与渲染层的迷你条一致：300×48 的 `.mini-player`。原生 Wayland 不允许
 *   客户端定位窗口，缩窄时左边缘不动、右边缘左移，
 *   所以迷你条落在主窗口左上角（放弃右上角对齐），隐藏宽度随窗口一起真正消失。
 */

/** 迷你条本体（与原型 `.mini-player` 的 w-[300px] h-12 一致） */
const FORM_BAR_WIDTH = 300
const FORM_BAR = 48

/** 「原点」：进入迷你形态前那份主窗口几何，还原时按它恢复宽高（位置另算） */
type MainBounds = { x: number; y: number; width: number; height: number; maximized: boolean }

const savedMain = new Map<number, MainBounds>()
const currentForm = new Map<number, WindowForm>()
const lastLayout = new Map<number, MiniWindowLayout>()
/** 迷你态挂的「最大化即还原」兜底监听：还原成主界面时按 id 摘掉 */
const antiMaxHandlers = new Map<number, () => void>()

/**
 * 迷你形态强制非最大化：**一切**最大化途径都要堵死。
 *
 *   · 系统窗口菜单的最大化项 / 双击标题栏（drag 区）/ 拖到屏幕边缘的吸附 / Win+上 ——
 *     都走 `setMaximizable(false)`：Windows 上这几条全部由它一并禁掉；
 *   · Wayland 下部分合成器（如 Mutter 的边缘平铺）不一定尊重 maximizable —— 兜底监听
 *     `maximize` 事件，一进来就还原（min=max 已锁死尺寸，吸附本身也进不来，这是双保险）；
 *   · `setFullScreenable(false)` 堵住「全屏」这一旁路（macOS 长按绿灯 / 部分 WM 的平铺）。
 * ★ 代价与还原：maximizable 是窗口级开关，还原成主界面时要把两把都开回去
 *   （exitMini 里按 savedMain.maximized 恢复最大化才能正常工作）。
 */
function enforceNonMaximized(win: BrowserWindow): void {
  win.setMaximizable(false)
  win.setFullScreenable(false)
  const block = (): void => {
    if (!win.isDestroyed() && win.isMaximized()) win.unmaximize()
  }
  win.on('maximize', block)
  antiMaxHandlers.set(win.id, block)
}

/** 还原成主界面：摘掉兜底监听，把最大化能力交还给主窗口 */
function releaseMaximize(win: BrowserWindow): void {
  const block = antiMaxHandlers.get(win.id)
  if (block) win.removeListener('maximize', block)
  antiMaxHandlers.delete(win.id)
  win.setMaximizable(true)
  win.setFullScreenable(true)
}

/*
 * 登录态窗口锁（渲染层 LoginPage 挂载时 true、离开时 false）。
 *
 * 与迷你形态的 enforceNonMaximized 同一套思路，但记账独立（antiMaxHandlers 是迷你态
 * 的）：登录页与迷你条在时间上不重叠（迷你钮在主界面里，登录页没有），分开记不串账。
 *
 * locked = true：
 *   · 先 unmaximize —— 从主界面「切换账号」进来时窗口可能是最大化状态，登录页不该停在上面；
 *   · setMaximizable(false)：双击 drag 区 / 拖到屏幕边缘的吸附 / Win+上 / 窗口菜单
 *     的最大化项，Windows 上由它一并禁掉，macOS 禁 zoom；
 *   · setResizable(false)：拖边拉伸手滑也进不来 —— 窗口保持进入时那一份尺寸；
 *   · maximize 事件兜底还原：Wayland 下部分合成器（Mutter 的边缘平铺）不一定尊重
 *     maximizable，与迷你态同一份双保险。
 * locked = false：全部原样放开（登录成功 / 本地使用离开登录页时）。
 */
const loginLockHandlers = new Map<number, () => void>()

export function setWindowLoginLock(win: BrowserWindow, locked: boolean): void {
  if (win.isDestroyed()) return
  if (locked) {
    if (win.isMaximized()) win.unmaximize()
    win.setMaximizable(false)
    win.setFullScreenable(false)
    win.setResizable(false)
    const block = (): void => {
      if (!win.isDestroyed() && win.isMaximized()) win.unmaximize()
    }
    win.on('maximize', block)
    loginLockHandlers.set(win.id, block)
    return
  }
  const block = loginLockHandlers.get(win.id)
  if (block) win.removeListener('maximize', block)
  loginLockHandlers.delete(win.id)
  win.setMaximizable(true)
  win.setFullScreenable(true)
  win.setResizable(true)
}

function formOf(win: BrowserWindow): WindowForm {
  return currentForm.get(win.id) ?? 'main'
}

/** 当前形态（windows.ts 的位置尺寸记忆用：迷你态的窗口尺寸不是主窗口几何，不落盘） */
export function getWindowForm(win: BrowserWindow): WindowForm {
  return formOf(win)
}

function layoutOf(win: BrowserWindow): MiniWindowLayout {
  return lastLayout.get(win.id) ?? { expanded: false, panelHeight: 0, menu: false }
}

/** 迷你形态的窗口高度：条 + （展开时的）面板；菜单那一档同旧实现 */
function miniHeight(layout: MiniWindowLayout): number {
  const panel = layout.expanded ? Math.max(180, Math.round(layout.panelHeight)) : 0
  return FORM_BAR + panel
}

/**
 * 形态切换时窗口该不该置顶。
 *
 * 导出给 index.ts 的设置 patch 用：设置页里改「迷你播放器置顶」时，主窗口若正停在
 * 迷你形态，要**当场**重落——否则要等下次切换形态才生效。
 *
 * ★ 主窗口（非迷你形态）**恒不置顶**：大窗口是拿来跟别的窗口并排用的，浮在最上层只会
 *   碍事（设置项已移除）。这里仍要显式 setAlwaysOnTop(false)——从迷你形态还原回来时，
 *   得把迷你条那份置顶摘掉。
 */
export function applyFormOnTop(win: BrowserWindow, store: ConfigStore, form?: WindowForm): void {
  const settings = store.getSettings()
  const target = form ?? formOf(win)
  if (target === 'mini') {
    win.setAlwaysOnTop(settings.miniAlwaysOnTop, 'floating')
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(settings.miniAlwaysOnTop, {
        visibleOnFullScreen: settings.miniAlwaysOnTop
      })
    }
    return
  }
  win.setAlwaysOnTop(false)
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(false)
}

/** 锁成固定尺寸：min = max = 目标值（与旧迷你窗同一套理由，见 mini-window.ts 的 applyBounds） */
function lockSize(win: BrowserWindow, width: number, height: number): void {
  win.setMinimumSize(width, FORM_BAR)
  win.setMaximumSize(width, height)
  win.setMinimumSize(width, height)
}

/*
 * 迷你形态平时收回缩放能力（resizable:false）：min=max 已把尺寸锁死，合成器
 * 不再提供整圈窗口边缘的原生缩放命中区 —— 鼠标移到迷你条边缘不会出现系统
 * 缩放光标，边缘事件全部归网页（用户明令：边缘不得有拖动/缩放状态）。
 * ★ Linux 坑（mini-window.ts 注释同源）：resizable:false 会把尺寸一次性写死，
 *   之后主进程 setBounds 被 WM 挡 —— 所以**摆尺寸前必须临时放开、摆完再收回**
 *   （setMiniFormLayout 同此口径；exitMini 回主形态本就要恢复可缩放，直接
 *   setResizable(true)）。
 */

/**
 * 进迷你形态：窗口缩成条本身大小（320×68），左上角不动。
 * 原生 Wayland 不能定位窗口，所以条落在主窗口左上角，而不是右上角。
 */
function enterMini(win: BrowserWindow, store: ConfigStore): void {
  /*
   * ★ 先取 bounds 再 unmaximize：最大化时 unmaximize 之后 getBounds 拿到的是
   *   「还原尺寸」，拿它算出来的右上角会落在还原后的窗口上，而不是用户眼前的
   *   那块最大化窗口 —— 迷你条于是出现在屏幕中间某处，看起来完全没对齐。
   */
  /*
   * ★ savedMain 存的必须是「主界面自己的尺寸」，不是最大化那一刻的屏幕尺寸：
   *   最大化状态下 getBounds 拿到的是 3440×1392，直接存的话迷你条会变成 3440 宽、
   *   还原时主窗口也回不到用户原本的大小 —— 表现就是「还原按钮恢复不了主播放器」。
   * ★ 顺序：先 unmaximize 再取 bounds。Wayland 下 unmaximize 是异步的，紧接着读
   *   可能仍拿着最大化尺寸 —— 所以最大化进入时**沿用上一次记录的非最大化尺寸**
   *   （exitMini 每次都存的是非最大化尺寸），没有记录（启动即最大化）才退回默认。
   */
  const maximized = win.isMaximized()
  const prev = savedMain.get(win.id)
  if (maximized) win.unmaximize()
  const bounds = win.getBounds()
  const fromPrev = maximized && prev
  savedMain.set(win.id, {
    x: fromPrev ? prev.x : bounds.x,
    y: fromPrev ? prev.y : bounds.y,
    width: fromPrev ? prev.width : bounds.width,
    height: fromPrev ? prev.height : bounds.height,
    maximized
  })

  /*
   * 初始尺寸优先用上一次上报的舞台尺寸（舞台化形态窗，见 setMiniFormLayout）：
   * 再次进迷你时窗口一步到位，不用等渲染层的 RO 链条报上来再弹一下；
   * 没有记录（第一次进 / 主进程刚起）退回老公式占位，反正马上会被覆盖。
   */
  const layout = layoutOf(win)
  const stage = layout.stage
  const width = stage ? Math.max(FORM_BAR_WIDTH, Math.round(stage.width)) : FORM_BAR_WIDTH
  const height = stage ? Math.max(FORM_BAR, Math.round(stage.height)) : miniHeight(layout)
  /*
   * ★ 窗口真的缩到舞台的大小，隐藏宽度彻底消除。
   *   Wayland 下 x 请求会被忽略，左边缘不动、右边缘左移 —— 条落在主窗口左上角。
   */
  win.setMinimumSize(width, FORM_BAR)
  win.setMaximumSize(width, height)
  win.setBounds({ x: bounds.x, y: bounds.y, width, height })
  lockSize(win, width, height)
  /* 尺寸摆完才收回缩放能力（Linux 上 resizable:false 会写死尺寸、之后的
     setBounds 被 WM 挡 —— 见上面的大注），边缘缩放光标随之消失 */
  win.setResizable(false)
  enforceNonMaximized(win)
  applyFormOnTop(win, store, 'mini')
}

/**
 * 还原成主界面：宽高取进入迷你前的值，位置沿用迷你态。
 */
function exitMini(win: BrowserWindow, store: ConfigStore): void {
  const miniBounds = win.getBounds()
  const main = savedMain.get(win.id)
  const width = main?.width ?? 1080
  const height = main?.height ?? 660
  /* 迷你态没有改过 x/y，直接沿用即可 */
  const target = { x: miniBounds.x, y: miniBounds.y }

  // 顺序：**先恢复缩放能力**（Linux resizable:false 会把尺寸写死，之后 min/max
  // 与 setBounds 都被它挡住 —— setMiniFormLayout 已验证的 true→松→摆 同款手法），
  // 再松上限、松下限，最后摆尺寸 —— 反过来会被旧的 min/max 卡住
  win.setResizable(true)
  const { workArea } = screen.getDisplayNearestPoint({ x: target.x, y: target.y })
  win.setMaximumSize(workArea.width, workArea.height)
  win.setMinimumSize(MIN_WIDTH, MIN_HEIGHT)
  win.setBounds({ x: target.x, y: target.y, width, height })
  /*
   * 队列浮层刚收起时，合成器手里还有一次在途的 resize；紧跟其后的 setBounds
   * 会被它盖回去（表现为界面已回主形态、窗口却还是 320 宽的迷你条）。
   * 补一次尺寸，位置沿用当前值，避免把用户在几十毫秒内的拖动撤销掉。
   */
  setTimeout(() => {
    if (win.isDestroyed() || formOf(win) !== 'main') return
    const current = win.getBounds()
    win.setBounds({ x: current.x, y: current.y, width, height })
  }, 80)
  if (main?.maximized) win.maximize()
  applyFormOnTop(win, store, 'main')
}

/** 切换形态（由渲染层的两个按钮调用） */
export function setWindowForm(win: BrowserWindow, store: ConfigStore, form: WindowForm): void {
  if (win.isDestroyed()) return
  if (formOf(win) === form) return
  currentForm.set(win.id, form)
  if (form === 'mini') enterMini(win, store)
  else exitMini(win, store)
}

/**
 * 迷你形态下面板展开 / 收起（或舞台尺寸变化）：位置不变，只改窗口尺寸。
 *
 * ★ 渲染层报了 stage（舞台化形态窗，见 MiniWindowLayout.stage）就按它钉 ——
 *   舞台尺寸已经把「迷你条在舞台内的位置 + 队列浮层」全算进去了，expanded /
 *   panelHeight / menu 三个量退役为兜底；没报 stage（独立迷你窗 / 旧调用方）
 *   仍走 miniHeight 老公式。
 */
export function setMiniFormLayout(win: BrowserWindow, layout: MiniWindowLayout): void {
  if (win.isDestroyed() || formOf(win) !== 'mini') return
  lastLayout.set(win.id, layout)

  const bounds = win.getBounds()
  let width = bounds.width
  let height = miniHeight(layout)
  if (layout.stage) {
    // 舞台尺寸 = 窗口尺寸（窗口矩形 = 可见面，阴影交系统）；下限兜到「条本身」那一档
    width = Math.max(FORM_BAR_WIDTH, Math.round(layout.stage.width))
    height = Math.max(FORM_BAR, Math.round(layout.stage.height))
  }

  // 先松上限才能长大；缩小时先松下限（与旧迷你窗同一顺序）。
  // ★ resizable:false 态下 setBounds 被 WM 挡（Linux 尺寸写死坑，见 lockSize 上的
  //   大注）—— 队列开合要改窗口高度，这里临时放开、摆完立刻收回，照字幕窗
  //   applyBounds 的同一套手法。
  win.setResizable(true)
  win.setMinimumSize(width, FORM_BAR)
  win.setMaximumSize(width, height)
  win.setBounds({ x: bounds.x, y: bounds.y, width, height })
  lockSize(win, width, height)
  win.setResizable(false)
}

/** 窗口销毁时清掉记账，避免 id 复用后串形态 */
export function forgetWindowForm(win: BrowserWindow): void {
  savedMain.delete(win.id)
  currentForm.delete(win.id)
  lastLayout.delete(win.id)
  if (!win.isDestroyed()) releaseMaximize(win)
  antiMaxHandlers.delete(win.id)
}
