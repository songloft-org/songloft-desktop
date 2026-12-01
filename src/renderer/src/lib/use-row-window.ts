/**
 * 长列表的**渲染窗口**：只挂视口附近那一段行（纯计算在 `row-window.ts`）。
 *
 * ★ 为什么需要：曲库分页能一直往下拉（1075 行实测过），全量挂 DOM 时每一次
 *   「换曲 / 收藏 / 元数据补齐 / 选中」都要把整张表重渲染一遍。窗口化之后
 *   DOM 行数只跟视口高度有关，跟总行数无关。
 *
 * ★ 滚动容器**每次现找、且必须真的能滚**：`.lib-body` 是 `grow shrink-0`，列表会被
 *   内容撑高，真正滚动的是 `.shell-body`（base.css 的 `overflow-y: auto`）。
 *   只按 `overflow-y: auto|scroll` 判会命中一个「声明了 auto、但内容没超高」的祖先，
 *   拿到 scrollTop 恒 0 —— 表现是窗口永远停在第一屏、滚到底只见空白（第一版就这么错的）。
 *
 * ★ 滚动事件用**文档级捕获**监听：滚动容器可能随内容高度变化而换人（页面层 ↔ 内滚），
 *   绑死在某个元素上会漏。捕获阶段能收到所有后代容器的 scroll，一帧最多算一次。
 *
 * ★ 量的是「第 0 行顶端在滚动坐标里的位置」，不依赖当前渲染窗口：窗口化之后第一条
 *   渲染出来的行是 `start` 而不是 0，拿它反推会把整段算错。
 */

import { useEffect, useState } from 'react'

import { ROW_WINDOW_ACTIVATE_ABOVE, visibleRowRange, type RowWindowRange } from './row-window'

/**
 * 往上找**真的能滚**的那个祖先；找不到就退到文档滚动层。
 *
 * 找不到（内容还没超出视口）返回 null —— 那时列表本来也不需要窗口化。
 */
function findScroller(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      node.scrollHeight > node.clientHeight + 1
    ) {
      return node
    }
  }
  const doc = document.scrollingElement
  return doc instanceof HTMLElement && doc.scrollHeight > doc.clientHeight + 1 ? doc : null
}

export interface RowWindowState extends RowWindowRange {
  /** 量出来的行高（含行间距）；没量到时为 0，调用方据此跳过占位 */
  rowHeight: number
}

export interface UseRowWindowOptions {
  /** 列表总行数（不是 DOM 行数） */
  total: number
  /** 列表根（`.lt`）：滚动容器由它向上现找 */
  listRef: React.RefObject<HTMLElement | null>
  /** 关掉就全量渲染（缩略图网格的行高不统一） */
  enabled?: boolean
}

/**
 * 返回这一帧该挂 `[start, end)`。
 *
 * 不满足窗口化条件时返回 `{ start: 0, end: total }` —— 与未接入时的行为逐字一致。
 * `rowHeight` 只在启用后有效，用来撑上下占位高度。
 */
export function useRowWindow({
  total,
  listRef,
  enabled = true
}: UseRowWindowOptions): RowWindowState {
  const [state, setState] = useState<RowWindowState>(() => ({
    start: 0,
    end: total,
    rowHeight: 0
  }))

  useEffect(() => {
    if (!enabled || total <= ROW_WINDOW_ACTIVATE_ABOVE) {
      setState({ start: 0, end: total, rowHeight: 0 })
      return
    }
    const list = listRef.current
    if (!list) {
      setState({ start: 0, end: total, rowHeight: 0 })
      return
    }
    let frame = 0

    /** 量一次：滚动容器 + 表头高度 + 行高 + 滚动位置 → 区间 */
    const measure = (): RowWindowState => {
      if (!list.isConnected) return { start: 0, end: total, rowHeight: 0 }
      const rows = list.querySelectorAll<HTMLElement>('.lt-row')
      if (rows.length === 0) return { start: 0, end: total, rowHeight: 0 }
      const scroller = findScroller(list)
      if (!scroller) return { start: 0, end: total, rowHeight: 0 }
      // 行高：优先用相邻两行的 offsetTop 差（把行间距算进去），只有一行时退回行高
      const rowHeight =
        rows.length > 1 && rows[1].offsetTop > rows[0].offsetTop
          ? rows[1].offsetTop - rows[0].offsetTop
          : rows[0].offsetHeight || 0
      const head = list.querySelector<HTMLElement>('.lt-head')
      const listRect = list.getBoundingClientRect()
      const scrollerRect = scroller.getBoundingClientRect()
      // 列表根在内容坐标里的位置（与此刻滚到哪儿无关），再加表头高度 = 第 0 行顶端
      const listTop = listRect.top - scrollerRect.top + scroller.scrollTop
      /*
       * ★ 表头高度只能用 offsetHeight，不能用 getBoundingClientRect()：`.lt-head` 是
       *   sticky 的，滚动时它一直贴在视口顶部，与列表根的视口坐标相减得到的是
       *   「从列表顶到视口」的几万像素，listTop 会一路顶到内容末尾 → 窗口永远停在
       *   第一屏（窗口化第二版就是这么错的，data-row-window 恒 "0-31" 即此）。
       *   末尾的 +2 是 `.lt-head` 的 mb-0.5。
       */
      const headHeight = head ? head.offsetHeight + 2 : 0
      const range = visibleRowRange({
        total,
        scrollTop: scroller.scrollTop,
        containerHeight: scroller.clientHeight,
        listTop: listTop + headHeight,
        rowHeight
      })
      return { ...range, rowHeight }
    }

    const update = (): void => {
      frame = 0
      const next = measure()
      setState((prev) =>
        prev.start === next.start && prev.end === next.end && prev.rowHeight === next.rowHeight
          ? prev
          : next
      )
    }

    // 一帧最多算一次：roll 在 Chromium 里可能一帧派发多次
    const schedule = (): void => {
      if (frame) return
      frame = requestAnimationFrame(update)
    }

    update()
    document.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule)
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule)
      observer.observe(list)
    }

    return () => {
      if (frame) cancelAnimationFrame(frame)
      document.removeEventListener('scroll', schedule, { capture: true })
      window.removeEventListener('resize', schedule)
      observer?.disconnect()
    }
  }, [enabled, total, listRef])

  // total 变了（往后加载了）而 effect 还没跑：先把区间夹回合法范围，避免多挂几百行
  if (state.end > total) return { start: 0, end: total, rowHeight: state.rowHeight }
  return state
}
