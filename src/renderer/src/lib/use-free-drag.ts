import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

/** 拖动启动阈值（视口像素）：没超过就当点击，不抢按钮的 click */
const DRAG_THRESHOLD = 3

/** 当前 CSS zoom（uiScale）：视口像素 ↔ layout 像素的倍率（尺寸上报方也要用它换算） */
export function currentZoom(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1
}

export interface FreeDragOptions {
  /**
   * 位置的 clamp 下限（两个方向同一个值）：浮块不许贴死舞台边缘，留着这条缝
   * 才有「拖空白处 = 移动整个窗口」的抓手。★ 建议给到 40 左右而不是贴边：
   * Wayland 下指针一出 OS 窗口 surface，motion 事件就断流（没有应用侧的全局
   * pointer grab，X11 的 capture 跨窗口投递在这里不成立）—— clamp 贴边时指针
   * 正好压在窗口边缘上，墙的最后一截会「卡死」而不是「停住」。
   */
  pad?: number
  /**
   * pointerdown 的准入判断：返回 false 就不启动拖动候选。
   * 浮块里混着交互件（按钮 / 滑条）时用它排除 —— 阈值机制只能保住「点一下」，
   * 拖滑条这种按住就动的操作必须从源头不让进。
   */
  accept?: (e: ReactPointerEvent<HTMLElement>) => boolean
  /**
   * 拖动激活 / 结束（跨过阈值那一刻）。宿主用它**临时撑大舞台**：给指针留出
   * 离边缘更远的缓冲，拖动中指针就不会出 surface 断流（表现为「拖到某个位置
   * 像撞墙，重试几次又能过去」—— 每次撞墙时上一次的 pos 已经把窗口撑大了一
   * 点，重试自然能多拖一段）。松手后宿主把舞台缩回真实包络。
   */
  onActiveChange?: (active: boolean) => void
  /**
   * pos 被 pad clamp 截掉的那一帧过冲量（layout 像素，正数 = 想去却被截住的方向量）。
   * 宿主拿它请求**窗口平移**（块顶到舞台死边后继续拖 = 带动 stage 一起移动）；
   * 主进程回推实际位移后宿主必须调 rebase 吸收，否则窗口移动会污染拖动基准，
   * 表现为块在屏幕上冻结不动。
   */
  onOvershoot?: (o: { x: number; y: number }) => void
}

/**
 * 「浮块在透明舞台里自由拖动」的通用逻辑（字幕窗的字幕块与迷你形态的迷你条共用）。
 *
 * ★ 为什么阈值之内不 setPointerCapture：捕获会把后续 pointer 事件（连带 click 的
 *   目标）重定向到浮块本身 —— 纯点击按钮时 click 就落不到按钮上了。超过阈值才捕获，
 *   之后指针滑出浮块也继续跟，再松手也不会误触按钮。
 * ★ clientX 是视口像素、pos 是 layout 像素：uiScale（CSS zoom）不为 1 时两者差一个
 *   倍率，增量按 currentZoom() 换算。
 * ★ 返回的 handlers 直接铺到浮块元素上（onPointerDown/Move/Up/Cancel 四件套）。
 */
export function useFreeDrag(initial: { x: number; y: number }, opts: FreeDragOptions = {}) {
  const [pos, setPos] = useState(initial)

  const drag = useRef<{
    pointerId: number
    startX: number
    startY: number
    baseX: number
    baseY: number
    active: boolean
  } | null>(null)

  const onPointerDown = (e: ReactPointerEvent<HTMLElement>): void => {
    if (e.button !== 0) return
    if (opts.accept && !opts.accept(e)) return
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseX: pos.x,
      baseY: pos.y,
      active: false
    }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>): void => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    if (!d.active) {
      // 阈值之内都算点击；超过才接管为拖动并捕获指针
      if (
        Math.abs(e.clientX - d.startX) < DRAG_THRESHOLD &&
        Math.abs(e.clientY - d.startY) < DRAG_THRESHOLD
      )
        return
      d.active = true
      opts.onActiveChange?.(true)
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    const zoom = currentZoom()
    const pad = opts.pad ?? 0
    const rawX = d.baseX + (e.clientX - d.startX) / zoom
    const rawY = d.baseY + (e.clientY - d.startY) / zoom
    const nextX = Math.max(pad, rawX)
    const nextY = Math.max(pad, rawY)
    setPos({ x: nextX, y: nextY })
    // 被 clamp 截掉的量交给宿主（块顶死边后带动窗口移动的衔接，见 onOvershoot 注）
    if (rawX < nextX || rawY < nextY) {
      opts.onOvershoot?.({ x: nextX - rawX, y: nextY - rawY })
    }
  }

  const onPointerEnd = (e: ReactPointerEvent<HTMLElement>): void => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    if (d.active) {
      e.currentTarget.releasePointerCapture(e.pointerId)
      opts.onActiveChange?.(false)
    }
    drag.current = null
  }

  /**
   * 窗口被主进程移动了 d（屏幕坐标）之后调用：把这份位移**吸收进拖动基准**。
   *
   * clientX = 屏幕x − 窗口x：窗口移动 d 的瞬间，同一屏幕点的 clientX/Y 突变 −d，
   * 不吸收的话下一次 move 的 pos 会被窗口移动反向抵消 —— 块在屏幕上冻结不动。
   * 推导：start ← start − d 使 client′ − start′ = client − start，pos 继续只
   * 表达「指针的屏幕位移」。uiScale（zoom）≠ 1 时主进程 DIP 与视口 px 差一个
   * 倍率，这里按 1:1 处理（uiScale=1 是常态；即便有偏差也是一次性微移不累积）。
   */
  const rebase = (d: { x: number; y: number }): void => {
    const cur = drag.current
    if (!cur) return
    cur.startX -= d.x
    cur.startY -= d.y
  }

  return {
    pos,
    setPos,
    rebase,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd
    }
  }
}
