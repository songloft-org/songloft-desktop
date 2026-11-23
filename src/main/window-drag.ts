import { screen } from 'electron'
import type { BrowserWindow } from 'electron'

/**
 * 渲染层驱动的窗口拖拽。
 *
 * ★ 不用 `-webkit-app-region`（它在空白/容器上反复失效，只有 LOGO 与文字这类有
 *   绘制内容的叶子生效，行为不可控）。改为：渲染层在可拖区域 pointerdown 时
 *   调用 `window.dragStart`，主进程以 60fps 轮询系统光标位置并移动窗口；
 *   pointerup / 指针离开窗口 / 失焦时调用 `window.dragEnd` 停止。
 * ★ 位置更新用 `setPosition`：本机实测 `setBounds` 能把窗口挪到新位置
 *   （切迷你形态时 x 从 0 变 760），说明这套 GNOME/Wayland 下坐标写入是通的。
 */

interface DragState {
  timer: NodeJS.Timeout
}

const active = new Map<number, DragState>()

export function startWindowDrag(win: BrowserWindow): void {
  if (win.isDestroyed() || active.has(win.id)) return
  if (win.isMaximized()) win.unmaximize()
  const startCursor = screen.getCursorScreenPoint()
  const [startX, startY] = win.getPosition()

  const timer = setInterval(() => {
    if (win.isDestroyed()) {
      stopWindowDrag(win)
      return
    }
    const cursor = screen.getCursorScreenPoint()
    // 用 setBounds 而不是 setPosition：切迷你形态实测这条路在本机 GNOME/Wayland 下可用
    const [width, height] = win.getSize()
    win.setBounds({
      x: startX + cursor.x - startCursor.x,
      y: startY + cursor.y - startCursor.y,
      width,
      height
    })
  }, 16)
  active.set(win.id, { timer })
}

export function stopWindowDrag(win: BrowserWindow): void {
  const state = active.get(win.id)
  if (!state) return
  clearInterval(state.timer)
  active.delete(win.id)
}
