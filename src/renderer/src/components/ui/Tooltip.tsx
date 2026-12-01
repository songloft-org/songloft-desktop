import { cloneElement, isValidElement, useLayoutEffect, useRef, useState } from 'react'
import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import type * as React from 'react'
import { createPortal } from 'react-dom'

import { useWinHost } from './win-host'

/**
 * 「一次性提示」默认多久收场（与「再按一次 Ctrl+A」那个确认窗口是同一个数）。
 *
 * ★ 3 秒：那句话本身就是「快点再按一下」的指令，等太久反而让人以为已经确认过了。
 */
export const FLASH_TIMEOUT = 3000

let flashNode: HTMLElement | null = null
let flashTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 弹一条**一次性**提示：不走悬停那条路，也不需要锚点 —— 键盘动作之后用来交代
 * 「刚才那一下为什么没有立刻生效、接下来该按什么」。
 *
 * ★ 它固定落在窗口正中而不是指针旁：键盘操作时指针可能根本不在窗口里。
 * ★ 只有超时会收它，新的提示直接顶掉旧的（不会叠两条）。
 */
export function flashTip(text: string, durationMs = FLASH_TIMEOUT): void {
  if (flashTimer !== null) window.clearTimeout(flashTimer)
  flashNode?.remove()

  const element = document.createElement('div')
  element.className =
    'fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[400] rounded-card bg-[rgba(44,43,51,.93)] px-3.5 py-2 text-label leading-[1.5] text-white shadow-[var(--shadow)] pointer-events-none animate-tip'
  element.setAttribute('role', 'status')
  element.textContent = text
  document.body.appendChild(element)

  flashNode = element
  flashTimer = window.setTimeout(() => {
    flashTimer = null
    flashNode?.remove()
    flashNode = null
  }, durationMs)
}

/**
 * 主题化 tooltip：替代原生 title 的统一悬停提示。
 *
 * - 配色全走 token（bg-surface / border-line / text-ink-2），换肤与明暗自动跟随；
 * - 定位：portal 到最近的 `.win`，默认**上方**居中，上方放不下翻到下方，水平方向夹在窗内；
 * - 交互：hover/focus 延迟出现，离开立即消失；点击触发元素也收起；
 * - 注入式：children 必须是单个元素，事件与 ref 直接合并到它身上，不引入包裹节点
 *   （包裹会让 truncate / flex-1 之类的布局类失效）。
 */
export function Tooltip({
  content,
  children,
  side = 'top',
  delay = 400
}: {
  content: React.ReactNode
  children: React.ReactNode
  side?: 'top' | 'bottom'
  delay?: number
}) {
  const [open, setOpen] = useState(false)
  const [placed, setPlaced] = useState<{ left: number; top: number; origin: string } | null>(null)
  const timer = useRef<number | null>(null)
  const { ref, host } = useWinHost<HTMLElement>()
  const tipRef = useRef<HTMLDivElement>(null)

  const show = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setOpen(true), delay)
  }
  const hide = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    setOpen(false)
  }

  useLayoutEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    []
  )

  // tooltip portal 在 .win 上，不受 .surface 的 visibility 管；切面必须主动收起
  useCloseOnSurfaceChange(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    setOpen(false)
  })

  useLayoutEffect(() => {
    if (!open || !host || !ref.current || !tipRef.current) return
    const wr = ref.current.getBoundingClientRect()
    const hr = host.getBoundingClientRect()
    const tw = tipRef.current.offsetWidth
    const th = tipRef.current.offsetHeight
    const gap = 7
    const pad = 8

    let cx = wr.left + wr.width / 2 - hr.left
    const half = tw / 2 + pad
    cx = Math.min(Math.max(cx, half), hr.width - half)

    const roomBottom = wr.bottom - hr.top + gap + th <= hr.height - pad
    const roomTop = wr.top - hr.top - gap - th >= pad
    let s = side
    if (s === 'bottom' && !roomBottom && roomTop) s = 'top'
    if (s === 'top' && !roomTop && roomBottom) s = 'bottom'

    setPlaced({
      left: cx - tw / 2,
      top: s === 'bottom' ? wr.bottom - hr.top + gap : wr.top - hr.top - gap - th,
      origin: s === 'bottom' ? 'top center' : 'bottom center'
    })
  }, [open, host, side, ref])

  if (!isValidElement(children)) return <>{children}</>

  const child = children as React.ReactElement<Record<string, unknown>>
  const p = child.props as {
    onMouseEnter?: (e: React.MouseEvent) => void
    onMouseLeave?: (e: React.MouseEvent) => void
    onFocus?: (e: React.FocusEvent) => void
    onBlur?: (e: React.FocusEvent) => void
    onClick?: (e: React.MouseEvent) => void
    disabled?: boolean
    style?: React.CSSProperties
    ref?: React.Ref<HTMLElement> | undefined
    'aria-label'?: string
  }

  const merge =
    <E,>(ours: () => void, theirs?: (e: E) => void) =>
    (e: E) => {
      theirs?.(e)
      ours()
    }

  const setRef = (el: HTMLElement | null) => {
    ref.current = el
    const theirs = p.ref
    if (typeof theirs === 'function') theirs(el)
    else if (theirs && typeof theirs === 'object') theirs.current = el
  }

  const ariaLabel = typeof content === 'string' && !p['aria-label'] ? { 'aria-label': content } : {}

  const tip =
    open && host ? (
      <div
        ref={tipRef}
        role="tooltip"
        className="pointer-events-none absolute z-50 max-w-[240px] rounded-card border-line border-solid bg-surface px-[10px] py-[7px] text-label leading-[1.55] text-ink-2 whitespace-pre-line [overflow-wrap:anywhere] border shadow-[var(--tip-shadow)] animate-tip"
        style={
          placed
            ? { left: placed.left, top: placed.top, transformOrigin: placed.origin }
            : { visibility: 'hidden', left: 0, top: 0 }
        }
      >
        {content}
      </div>
    ) : null

  // disabled 的按钮不派发鼠标事件，注入挂不上 —— 退回包裹模式，并让 hit-test 落到包裹层。
  // ★ `data-tip-wrap` 是这层包裹的稳定钩子：它只在 disabled 时出现，会让父级的 `>` 直系
  // 选择器失效（直系子元素从 button 变成 span）。依赖直系布局的地方要用 `[data-tip-wrap]`
  // 把这层让过去的布局认领回来，否则会出现「一禁用就缩水」（见 theme.css 的 .lib-btns）。
  if (p.disabled === true) {
    return (
      <>
        <span
          ref={ref}
          data-tip-wrap=""
          className="inline-flex"
          onMouseEnter={show}
          onMouseLeave={hide}
          onFocus={show}
          onBlur={hide}
          onClick={hide}
        >
          {cloneElement(child, { style: { ...(p.style ?? {}), pointerEvents: 'none' } })}
        </span>
        {host ? createPortal(tip, host) : null}
      </>
    )
  }

  return (
    <>
      {cloneElement(child, {
        ref: setRef,
        onMouseEnter: merge(show, p.onMouseEnter),
        onMouseLeave: merge(hide, p.onMouseLeave),
        onFocus: merge(show, p.onFocus),
        onBlur: merge(hide, p.onBlur),
        onClick: merge(hide, p.onClick),
        ...ariaLabel
      })}
      {host ? createPortal(tip, host) : null}
    </>
  )
}
