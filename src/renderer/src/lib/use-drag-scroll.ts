import { useRef, useState } from 'react'
import type { DragEvent, MouseEvent, PointerEvent } from 'react'

/** 判定为「拖拽」的最小位移（px）：低于它的按下/抬起仍是一次普通点击 */
const DRAG_THRESHOLD = 4

/**
 * 该不该接管这次指针按下。
 *
 * 只接管鼠标左键：触控板与触屏本来就能横向滑动，抢过来只会破坏原生手感。
 */
export function shouldDrag(pointerType: string, button: number): boolean {
  return pointerType === 'mouse' && button === 0
}

/**
 * 横向容器的「鼠标按住拖动」。
 *
 * ★ 不经过 React 状态：拖动过程中直接改 `scrollLeft`，state 只在「开始拖 / 结束拖」
 *   各切一次（只为了换 grab / grabbing 光标）。
 * ★ 拖完松手会派发一次 click —— 不吞掉的话，用户拖一下就会莫名进入某张专辑。
 *   抑制标记在**下一次 pointerdown** 重置，不依赖定时器（click 与 pointerup 的先后
 *   在规范里是同一轮用户交互，用 timer 复位会有竞态）。
 * ★ 返回的 handlers 直接摊在容器上；`onClickCapture` 必须是捕获阶段，
 *   否则卡片自己的 onClick 已经先把导航做了。
 */
export function useDragScroll(enabled: boolean): {
  dragging: boolean
  handlers: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void
    onPointerMove: (e: PointerEvent<HTMLElement>) => void
    onPointerUp: (e: PointerEvent<HTMLElement>) => void
    onPointerCancel: (e: PointerEvent<HTMLElement>) => void
    onClickCapture: (e: MouseEvent<HTMLElement>) => void
    onDragStart: (e: DragEvent<HTMLElement>) => void
  }
} {
  const [dragging, setDragging] = useState(false)
  const gesture = useRef<{
    id: number
    startX: number
    startLeft: number
    moved: boolean
  } | null>(null)
  const suppressClick = useRef(false)

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    // 新一轮手势开始：上一次拖拽没跟 click 的残留标记在这里作废
    suppressClick.current = false
    if (!enabled || !shouldDrag(e.pointerType, e.button)) return
    gesture.current = {
      id: e.pointerId,
      startX: e.clientX,
      startLeft: e.currentTarget.scrollLeft,
      moved: false
    }
    /*
     * ★ 这里**不能**立刻 setPointerCapture：捕获会把 pointerup 的目标改成容器，
     *   click 随「按下/抬起目标的最近公共祖先」落到容器上 —— 卡片自己的 onClick
     *   就再也不会触发（普通点击也打不开专辑）。
     *   捕获留到真的越过阈值、确定是拖拽之后再设；那一次 click 本来就要被吞掉。
     */
  }

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const current = gesture.current
    if (!current || current.id !== e.pointerId) return
    const dx = e.clientX - current.startX
    if (!current.moved) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return
      current.moved = true
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragging(true)
    }
    e.preventDefault()
    e.currentTarget.scrollLeft = current.startLeft - dx
  }

  const endDrag = (e: PointerEvent<HTMLElement>) => {
    const current = gesture.current
    if (!current || current.id !== e.pointerId) return
    gesture.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (!current.moved) return
    suppressClick.current = true
    setDragging(false)
  }

  const onClickCapture = (e: MouseEvent<HTMLElement>) => {
    if (!suppressClick.current) return
    suppressClick.current = false
    e.preventDefault()
    e.stopPropagation()
  }

  // 封面是 <img>，浏览器默认会拖图：横带里的拖拽只该滚容器
  const onDragStart = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
  }

  return {
    dragging,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onClickCapture,
      onDragStart
    }
  }
}
