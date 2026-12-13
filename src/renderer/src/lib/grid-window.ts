/**
 * 缩略图网格的**渲染窗口**（纯计算）—— 只算这一帧该挂哪一段卡片，DOM 在
 * `use-grid-window.ts` 里。
 *
 * ★ 为什么列表窗口化之外还要这一份：网格用 `repeat(auto-fill, minmax(86px, 1fr))`
 *   自适应列数，**行高不等于卡片高**（一张卡的封面 + 两行文字 + 行间距），而且列数随窗口
 *   宽度变化 —— 所以列表那套「按固定行高折算」不能直接搬：这里必须先量出**列数**与
 *   **行高**，再按「行」折算成卡片下标区间。
 * ★ 曲库缩略图模式实测 3244 张卡、约 65,800 个 DOM 节点，滚动一次要重排整片；窗口化后
 *   DOM 只跟视口高度有关，与总卡数无关。
 * ★ 只在超过阈值时启用（`GRID_WINDOW_ACTIVATE_ABOVE`）：短列表本来没有性能问题，
 *   全挂的行为与改动前逐字一致，也让「刚过阈值」时不会跳变。
 */

/** 视口上下各多挂几行卡片（快速滚动时那一帧不至于看见空白） */
export const GRID_WINDOW_OVERSCAN_ROWS = 3

/** 超过这么多张卡才开窗口（以下全挂） */
export const GRID_WINDOW_ACTIVATE_ABOVE = 240

export interface GridWindowInput {
  /** 卡片总数 */
  total: number
  /** 当前列数（由 DOM 量出；≤0 表示还没量到，一律全挂） */
  columns: number
  /** 滚动容器当前的 scrollTop */
  scrollTop: number
  /** 滚动容器的可视高度 */
  containerHeight: number
  /** 网格内容顶端在滚动坐标里的位置 */
  listTop: number
  /** 一行的高度（含行间距） */
  rowHeight: number
  overscanRows?: number
  activateAbove?: number
}

export interface GridWindowRange {
  /** 要挂的第一张卡（含） */
  start: number
  /** 要挂的最后一张卡（不含） */
  end: number
  /** 要挂的第一行（含）—— 撑上占位用 */
  startRow: number
  /** 要挂的最后一行（不含）—— 撑下占位用 */
  endRow: number
}

/**
 * 算出这一帧该挂 `[start, end)`（行对齐）。
 *
 * 不含的状态一律「全挂」：短列表、还没量到列数/行高、首帧 —— 宁可多挂几张卡，
 * 也别因为一个 0 把网格算成空的。
 */
export function visibleGridRange(input: GridWindowInput): GridWindowRange {
  const { total, columns, scrollTop, containerHeight, listTop, rowHeight } = input
  const overscanRows = input.overscanRows ?? GRID_WINDOW_OVERSCAN_ROWS
  const activateAbove = input.activateAbove ?? GRID_WINDOW_ACTIVATE_ABOVE
  const safeTotal = Math.max(0, total)
  const cols = Math.max(1, Math.floor(columns) || 1)
  const totalRows = Math.ceil(safeTotal / cols)
  const all: GridWindowRange = { start: 0, end: safeTotal, startRow: 0, endRow: totalRows }

  if (safeTotal <= 0) return all
  if (!(columns > 0) || !(rowHeight > 0) || safeTotal <= activateAbove) return all

  // `scrollTop - listTop` = 视口顶端落在网格里的位置；上面还有东西时为负，夹到 0 即首行
  const firstRow = Math.floor(Math.max(0, scrollTop - listTop) / rowHeight)
  // +1 给「视口正好切在两行之间」留余量
  const visibleRows = Math.ceil(Math.max(0, containerHeight) / rowHeight) + 1
  const startRow = Math.max(0, Math.min(firstRow, totalRows - 1) - overscanRows)
  const endRow = Math.min(totalRows, firstRow + visibleRows + overscanRows)
  const start = Math.min(safeTotal, startRow * cols)
  const end = Math.min(safeTotal, Math.max(start, endRow * cols))
  return { start, end, startRow, endRow: Math.max(startRow, endRow) }
}

/** 上下占位高度：把窗口之前/之后的行用空白撑出来，滚动条长度才不变 */
export function gridWindowPadding(input: {
  columns: number
  rowHeight: number
  startRow: number
  endRow: number
  total: number
}): { padTop: number; padBottom: number } {
  const { rowHeight, startRow, endRow, total } = input
  const cols = Math.max(1, Math.floor(input.columns) || 1)
  if (!(rowHeight > 0)) return { padTop: 0, padBottom: 0 }
  const totalRows = Math.ceil(Math.max(0, total) / cols)
  return {
    padTop: Math.max(0, startRow) * rowHeight,
    padBottom: Math.max(0, totalRows - endRow) * rowHeight
  }
}
