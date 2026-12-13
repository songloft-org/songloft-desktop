/**
 * 缩略图网格的**渲染窗口**：只挂视口附近那几行卡片（纯计算在 `grid-window.ts`）。
 *
 * ★ 为什么不能直接复用列表那套 `useRowWindow`：
 *   · 网格是 `repeat(auto-fill, minmax(86px, 1fr))`，**列数随窗口宽度变**，所以行高
 *     只在同一列数下成立 —— 每次滚动 / resize 都要先量列数；
 *   · 卡片高度 = 封面（aspect-square，随列宽变）+ 两行文字，与列表固定 `--row-h` 不同；
 *   · 判断区间要落到「行」上，再用列数折算成卡片下标，否则窗口边界会切在半行中间。
 * ★ 滚动容器与 `useRowWindow` 一样**每次现找、且必须真的能滚**（`.gs` 有两种形态：
 *   自带滚动的内滚、以及 `.lib-outer` 统一滚动的页面级）。滚动事件用文档级捕获，
 *   因为容器可能随内容高度变化而换人。
 * ★ 首帧 / 未量到时不启用（返回全挂）：宁可多挂几张卡，也不要因为一次 0 让网格空掉。
 */

import { useEffect, useState } from 'react'

import {
  GRID_WINDOW_ACTIVATE_ABOVE,
  gridWindowPadding,
  visibleGridRange,
  type GridWindowRange
} from './grid-window'

/** 往上找**真的能滚**的那个祖先；找不到退到文档滚动层（与 use-row-window 同口径） */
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

export interface GridWindowState extends GridWindowRange {
  /** 量出来的列数（0 = 没量到） */
  columns: number
  /** 量出来的行高（含行间距；0 = 没量到） */
  rowHeight: number
  padTop: number
  padBottom: number
}

export interface UseGridWindowOptions {
  /** 卡片总数（不是 DOM 数） */
  total: number
  /** 网格根（`.gs`） */
  listRef: React.RefObject<HTMLElement | null>
}

const ALL = (total: number): GridWindowState => ({
  start: 0,
  end: total,
  startRow: 0,
  endRow: total,
  columns: 0,
  rowHeight: 0,
  padTop: 0,
  padBottom: 0
})

/**
 * 返回这一帧该挂 `[start, end)` 与上下占位。
 *
 * 不满足窗口化条件时返回全挂（与未接入时的行为逐字一致）。
 */
export function useGridWindow({ total, listRef }: UseGridWindowOptions): GridWindowState {
  const [state, setState] = useState<GridWindowState>(() => ALL(total))

  useEffect(() => {
    if (total <= GRID_WINDOW_ACTIVATE_ABOVE) {
      setState(ALL(total))
      return
    }
    const list = listRef.current
    if (!list) {
      setState(ALL(total))
      return
    }
    let frame = 0
    // 上一次量到的好值：窗口落在末行（只剩半行卡片）时不能用「当前挂了几张」反推列数
    const lastGood = { columns: 0, rowHeight: 0 }

    const measure = (): GridWindowState | null => {
      if (!list.isConnected) return ALL(total)
      /*
       * 隐藏槽（page-keep data-hidden → display:none）会以 0 尺寸触发一次重算。
       * 隐藏态下量不到任何几何，还可能把 fallback 的列数数成「全部卡片数」
       * （隐藏时所有卡片 offsetTop 相同），进而把窗口塌成全量挂载。
       * 这里直接保持现状不动 —— 上一帧的窗口在隐藏期间没有意义也没害处，
       * 等切回可见（RO 以真实尺寸再触发）时自然恢复正确窗口。
       */
      if (list.offsetWidth === 0 && list.offsetHeight === 0) return null
      const firstCard = list.querySelector<HTMLElement>('.gs-card')
      if (!firstCard) return ALL(total)
      const scroller = findScroller(list)
      if (!scroller) return ALL(total)

      /*
       * 列数：读 `grid-template-columns` 展开后的轨道数。★ 不能数「当前挂了几张卡」——
       * 窗口落在末行时只剩半行，数出来会偏小，进而把窗口越算越窄（自我收缩）。
       * auto-fill 展开后每个轨道一段像素值，按空白切分即可。
       */
      const style = getComputedStyle(list)
      const tracks = style.gridTemplateColumns.trim().split(/\s+/).filter(Boolean)
      let columns = tracks.length > 0 && tracks[0] !== 'none' ? tracks.length : 0
      if (!columns) {
        // 非 grid（或浏览器没给展开值）：退回「同行卡片 offsetTop 相同」的判定
        const cards = list.querySelectorAll<HTMLElement>('.gs-card')
        if (cards.length < 2) return ALL(total)
        const firstTop = cards[0].offsetTop
        columns = 1
        while (columns < cards.length && cards[columns].offsetTop === firstTop) columns += 1
      }

      // 行高 = 卡高 + 行间距（gap 不进 offsetHeight，但会被行长吃进去）
      const rowGap = Number.parseFloat(style.rowGap) || 0
      let rowHeight = firstCard.offsetHeight + rowGap
      if (!(rowHeight > 0)) rowHeight = lastGood.rowHeight
      if (!(columns > 0) || !(rowHeight > 0)) return ALL(total)
      lastGood.columns = columns
      lastGood.rowHeight = rowHeight

      const listRect = list.getBoundingClientRect()
      const scrollerRect = scroller.getBoundingClientRect()
      /*
       * 窗口外的行是拿**容器 padding** 撑出来的（占位行会多吃一行 gap，滚动会跳格）。
       * ★ 这里取的必须是网格**边框盒顶端**，**不能**再加 paddingTop：padding 在盒内，
       *   盒子顶端不随 padding 变（实测 padTop 从 0 变到 13192，这一项恒为 139），
       *   所以 `scrollTop - listTop` 直接就是「视口落在第几行」，是**绝对行号**。
       *   把 paddingTop 加进来会把这个差算成「距窗口首行多远」，区间立刻塌回第一屏
       *   （实测滚到 25% 时变成 `0-96` + 53,584px 下占位，整屏空白）。
       */
      const listTop = listRect.top - scrollerRect.top + scroller.scrollTop
      const range = visibleGridRange({
        total,
        columns,
        scrollTop: scroller.scrollTop,
        containerHeight: scroller.clientHeight,
        listTop,
        rowHeight
      })
      // 网格没有 sticky 表头：listTop 就是内容坐标里的网格顶端
      const pad = gridWindowPadding({
        columns,
        rowHeight,
        startRow: range.startRow,
        endRow: range.endRow,
        total
      })
      return { ...range, columns, rowHeight, ...pad }
    }

    const update = (): void => {
      frame = 0
      const next = measure()
      // measure 返回 null = 隐藏态量不到几何，保持现状（不触发重渲染）
      if (!next) return
      setState((prev) =>
        prev.start === next.start &&
        prev.end === next.end &&
        prev.columns === next.columns &&
        prev.rowHeight === next.rowHeight
          ? prev
          : next
      )
    }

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
  }, [total, listRef])

  // total 变了而 effect 还没跑：先把区间夹回合法范围，避免多挂几百张
  if (state.end > total) return ALL(total)
  return state
}
