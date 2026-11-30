import { useEffect, useLayoutEffect } from 'react'

import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'

// 行级「⋯ / 右键」菜单的共享实现（曲库 rmOpen / rmClose、歌单 pmOpen 两套规则的合并版）。
// 菜单内容仍由各 pane 按 menu.id 反查后内联渲染，这里只管：锚点、定位、开合与键盘导航。

export type RmenuState = { id: string; rect: DOMRect } | null

// useRmenu 对状态形状的最小要求：只要带锚点矩形（歌单菜单是 { key, name, rect }，歌曲菜单是 { id, rect }）
type RmenuLike = { rect: DOMRect }

// 右键菜单的「点锚」：宽高为 0 的 DOMRect，placeRmenu 会以鼠标点为菜单左上角
export function ptRect(x: number, y: number): DOMRect {
  return new DOMRect(x, y, 0, 0)
}

// 统一定位（原稿 rmOpen / pmOpen 规则的合并）：
// • 点锚（右键，宽高为 0）→ 菜单左上角放在鼠标位置
// • 矩形锚（⋯ 按钮）→ 右对齐 anchor，左侧塞不下翻左对齐
// • 下方放不下翻上方；边缘 clamp 到视口（不传 pane）或面板矩形（传 pane，歌单两处的口径）
// 定位后把焦点交给菜单容器，↑/↓ 键导航才有落点（preventScroll 避免触发 scroll 收起）
export function placeRmenu(el: HTMLDivElement, rect: DOMRect, pane?: DOMRect | null) {
  const mw = el.offsetWidth,
    mh = el.offsetHeight
  const pt = rect.width === 0 && rect.height === 0
  let x: number, y: number
  if (pane) {
    const minX = pane.left + 6,
      maxX = pane.right - mw - 6
    const minY = pane.top + 6,
      maxY = pane.bottom - mh - 6
    x = Math.max(minX, Math.min(pt ? rect.left : rect.right - mw, maxX))
    y = rect.bottom + 6
    if (y > maxY) y = rect.top - mh - 6
    y = Math.max(minY, Math.min(y, maxY))
  } else {
    x = pt ? rect.left : rect.right - mw
    if (!pt && x < 8) x = rect.left
    x = Math.min(Math.max(8, x), window.innerWidth - mw - 8)
    y = rect.bottom + 6
    if (y + mh > window.innerHeight - 8) y = Math.max(8, rect.top - mh - 6)
  }
  el.style.left = x + 'px'
  el.style.top = y + 'px'
  el.focus({ preventScroll: true })
}

// 菜单容器的键盘导航：↑/↓/Home/End 在菜单项间移动焦点；触发与确认交给按钮原生行为
export function menuKeys(e: ReactKeyboardEvent<HTMLDivElement>) {
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
  if (!items.length) return
  const idx = items.indexOf(document.activeElement as HTMLButtonElement)
  let next = -1
  if (e.key === 'ArrowDown') next = idx < 0 ? 0 : Math.min(idx + 1, items.length - 1)
  else if (e.key === 'ArrowUp') next = idx < 0 ? items.length - 1 : Math.max(idx - 1, 0)
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = items.length - 1
  if (next >= 0) {
    e.preventDefault()
    items[next].focus()
  }
}

// 菜单开合与定位 hook：
// • 外点 / Esc / 滚动 / 缩放收起；点击豁免 closeSel（⋯ 按钮自带 data-*，由组件自己 toggle）
// • contextmenu 也会收起，但豁免 ctxSel —— 右键点在别的条目上时组件会把菜单挪过去，而不是先关再开
//   （React 处理器与 document 监听同一次事件派发内先后入队，若不豁免会被「先开再关」抵消）
// • opts.paneRef 传入时 clamp 到面板矩形（歌单两处口径），否则 clamp 视口（曲库口径）
export function useRmenu<T extends RmenuLike>(
  menu: T | null,
  setMenu: (v: null) => void,
  menuRef: { current: HTMLDivElement | null },
  opts?: { paneRef?: { current: HTMLElement | null }; closeSel?: string; ctxSel?: string }
) {
  const { paneRef, closeSel = '[data-rmenu]', ctxSel = '[data-rmenu],[data-sid]' } = opts || {}
  // 切内容面时菜单一律收起（fixed 定位的菜单不受父级 visibility 约束）
  useCloseOnSurfaceChange(() => setMenu(null))
  // 目标标识（歌曲菜单用 id、歌单菜单用 key）：目标变化时重挂监听；仅锚点变化（右键挪位）不重挂
  const dep = menu
    ? 'id' in menu
      ? (menu as { id: string }).id
      : (menu as unknown as { key: string }).key
    : undefined
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return
    placeRmenu(menuRef.current, menu.rect, paneRef?.current?.getBoundingClientRect() ?? null)
    // menuRef / paneRef 都是调用方的 useRef（身份稳定），进依赖只为满足 exhaustive-deps，不引起重跑
  }, [menu, menuRef, paneRef])
  useEffect(() => {
    // 用 dep（id/key）当守卫而不是 menu：菜单对象在右键挪位时会换新 rect（dep 不变），
    // 监听不必跟着重挂 —— 与下面依赖里不含 menu 是同一件事的两面
    if (dep === undefined) return
    const exempt = (t: Node | null, sel: string) =>
      t instanceof Element && (menuRef.current?.contains(t) || !!t.closest(sel))
    const close = (e: Event) => {
      if (!exempt(e.target as Node | null, closeSel)) setMenu(null)
    }
    const ctxClose = (e: Event) => {
      if (!exempt(e.target as Node | null, ctxSel)) setMenu(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
    }
    /*
     * ★ 这两个必须**具名**再加：以前是内联箭头函数，cleanup 里没有对应引用可摘 ——
     *   每换一次菜单目标（dep 变化）就多挂一份 scroll / resize 监听，越开越多。
     *   scroll 用捕获阶段：滚动发生在任意内层容器里都要收起菜单。
     */
    const onScroll = () => setMenu(null)
    const onResize = () => setMenu(null)
    document.addEventListener('click', close)
    document.addEventListener('contextmenu', ctxClose)
    document.addEventListener('keydown', key)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('contextmenu', ctxClose)
      document.removeEventListener('keydown', key)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
    // closeSel / ctxSel 是字符串（值比较，字面量恒等）；menuRef / setMenu 是调用方的
    // useRef / useState setter，身份稳定 —— 都不会引起多余的重挂
  }, [dep, closeSel, ctxSel, menuRef, setMenu])
}
