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
 * ★ 高度口径必须与渲染层的迷你条一致（48px 的 `.mini-player` + 每边 10px 阴影边距）。
 *   宽度**故意保持主窗口的宽度**：原生 Wayland 不允许客户端定位窗口，缩窄只会贴左上角；
 *   宽度不变时只缩高度，右边缘天然与主窗口对齐，条画在窗口最右侧即可。
 */

/** 迷你条本体高度（与原型 `.mini-player` 的 h-12 一致；宽度由窗口宽度决定） */
const FORM_BAR = 48
/** 四周留给窗口阴影的透明边距（与 styles/base.css 的 --win-edge 同值） */
const FORM_EDGE = 10
const PAD = FORM_EDGE * 2

/** 「原点」：进入迷你形态前那份主窗口几何，还原时按它恢复宽高（位置另算） */
type MainBounds = { x: number; y: number; width: number; height: number; maximized: boolean }

const savedMain = new Map<number, MainBounds>()
const currentForm = new Map<number, WindowForm>()
const lastLayout = new Map<number, MiniWindowLayout>()

function formOf(win: BrowserWindow): WindowForm {
  return currentForm.get(win.id) ?? 'main'
}

function layoutOf(win: BrowserWindow): MiniWindowLayout {
  return lastLayout.get(win.id) ?? { expanded: false, panelHeight: 0, menu: false }
}

/** 迷你形态的窗口高度：条 + （展开时的）面板 + 阴影边距；菜单那一档同旧实现 */
function miniHeight(layout: MiniWindowLayout): number {
  const panel = layout.expanded ? Math.max(180, Math.round(layout.panelHeight)) : 0
  return FORM_BAR + panel + PAD
}

/** 形态切换时窗口该不该置顶：两种形态各读各的设置 */
function applyFormOnTop(win: BrowserWindow, store: ConfigStore, form: WindowForm): void {
  const settings = store.getSettings()
  if (form === 'mini') {
    win.setAlwaysOnTop(settings.miniAlwaysOnTop, 'floating')
    if (process.platform === 'darwin') {
      win.setVisibleOnAllWorkspaces(settings.miniAlwaysOnTop, {
        visibleOnFullScreen: settings.miniAlwaysOnTop
      })
    }
    return
  }
  win.setAlwaysOnTop(settings.alwaysOnTop)
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(false)
}

/** 锁成固定尺寸：min = max = 目标值（与旧迷你窗同一套理由，见 mini-window.ts 的 applyBounds） */
function lockSize(win: BrowserWindow, width: number, height: number): void {
  win.setMinimumSize(width, FORM_BAR + PAD)
  win.setMaximumSize(width, height)
  win.setMinimumSize(width, height)
}

/**
 * 进迷你形态。
 *
 * 对齐：**右上角** —— 迷你窗的右边贴住主窗口的右边，顶边贴住主窗口的顶边。
 * 这样从主界面切过去时，迷你条正好落在主窗口标题栏右端那一带，视觉上像「收起来」，
 * 而不是跳到屏幕某个角落。
 */
function enterMini(win: BrowserWindow, store: ConfigStore): void {
  /*
   * ★ 先取 bounds 再 unmaximize：最大化时 unmaximize 之后 getBounds 拿到的是
   *   「还原尺寸」，拿它算出来的右上角会落在还原后的窗口上，而不是用户眼前的
   *   那块最大化窗口 —— 迷你条于是出现在屏幕中间某处，看起来完全没对齐。
   */
  const maximized = win.isMaximized()
  const bounds = win.getBounds()
  savedMain.set(win.id, { ...bounds, maximized })
  if (maximized) win.unmaximize()

  const height = miniHeight(layoutOf(win))
  /*
   * ★ 关键：**宽度保持不变，只缩高度**。
   *
   *   原生 Wayland 不允许客户端定位窗口（xdg_toplevel 没有位置），
   *   `setBounds` 里的 x 会被合成器忽略，缩窄的窗口只会贴着原来的**左上角**，
   *   于是迷你条永远落在主窗口左上角。
   *   而只改高度时，左上角不动、宽度不变 → 右边缘天然还是主窗口的右边缘，
   *   把条画在窗口最右侧，就与主窗口右上角对齐了 —— 完全不依赖移动窗口。
   */
  const width = bounds.width
  win.setMinimumSize(width, FORM_BAR + PAD)
  win.setMaximumSize(width, height)
  win.setBounds({ x: bounds.x, y: bounds.y, width, height })
  lockSize(win, width, height)
  applyFormOnTop(win, store, 'mini')
}

/**
 * 还原成主界面：宽高取进入迷你前的值，位置沿用迷你态（迷你态只缩过高度）。
 */
function exitMini(win: BrowserWindow, store: ConfigStore): void {
  const miniBounds = win.getBounds()
  const main = savedMain.get(win.id)
  const width = main?.width ?? 1080
  const height = main?.height ?? 660
  /*
   * 迷你态从没动过 x/y（只缩高度），右边缘天然还是主窗口的右边缘，
   * 所以还原也不需要反算位置 —— 直接沿用即可。
   */
  const target = { x: miniBounds.x, y: miniBounds.y }

  // 顺序：先松上限、再松下限，最后摆尺寸 —— 反过来会被旧的 min/max 卡住
  const { workArea } = screen.getDisplayNearestPoint({ x: target.x, y: target.y })
  win.setMaximumSize(workArea.width, workArea.height)
  win.setMinimumSize(MIN_WIDTH, MIN_HEIGHT)
  win.setResizable(true)
  win.setBounds({ x: target.x, y: target.y, width, height })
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

/** 迷你形态下面板展开 / 收起：只改窗口高度，位置与右上角对齐关系不变 */
export function setMiniFormLayout(win: BrowserWindow, layout: MiniWindowLayout): void {
  if (win.isDestroyed() || formOf(win) !== 'mini') return
  lastLayout.set(win.id, layout)
  const height = miniHeight(layout)
  const bounds = win.getBounds()
  // 先松上限才能长大；缩小时先松下限（与旧迷你窗同一顺序）
  win.setMinimumSize(bounds.width, FORM_BAR + PAD)
  win.setMaximumSize(bounds.width, height)
  win.setBounds({ x: bounds.x, y: bounds.y, width: bounds.width, height })
  lockSize(win, bounds.width, height)
}

/** 窗口销毁时清掉记账，避免 id 复用后串形态 */
export function forgetWindowForm(win: BrowserWindow): void {
  savedMain.delete(win.id)
  currentForm.delete(win.id)
  lastLayout.delete(win.id)
}
