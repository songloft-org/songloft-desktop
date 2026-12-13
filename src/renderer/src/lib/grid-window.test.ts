import { describe, expect, it } from 'vitest'

import {
  GRID_WINDOW_ACTIVATE_ABOVE,
  GRID_WINDOW_OVERSCAN_ROWS,
  gridWindowPadding,
  visibleGridRange
} from './grid-window'

const base = {
  total: 3000,
  columns: 10,
  scrollTop: 0,
  containerHeight: 800,
  listTop: 0,
  rowHeight: 130
}

describe('网格窗口区间', () => {
  it('短列表 / 未量到列数 / 未量到行高时全挂', () => {
    const small = visibleGridRange({ ...base, total: GRID_WINDOW_ACTIVATE_ABOVE })
    expect(small).toEqual({ start: 0, end: 240, startRow: 0, endRow: 24 })

    // 列数未知时「一行」无从谈起，按一张卡一行收口（占位恒为 0，与未接入一致）
    expect(visibleGridRange({ ...base, columns: 0 })).toEqual({
      start: 0,
      end: 3000,
      startRow: 0,
      endRow: 3000
    })
    expect(visibleGridRange({ ...base, rowHeight: 0 })).toEqual({
      start: 0,
      end: 3000,
      startRow: 0,
      endRow: 300
    })
    expect(visibleGridRange({ ...base, total: 0 })).toEqual({
      start: 0,
      end: 0,
      startRow: 0,
      endRow: 0
    })
  })

  it('首屏只挂视口内若干行 + 上下 overscan', () => {
    // 800 / 130 ≈ 6.2 → 7 行可见 + 1 行余量；上下各 overscan 3 行 → 0..(7+1+3)
    const range = visibleGridRange(base)
    expect(range.startRow).toBe(0)
    expect(range.endRow).toBe(7 + 1 + GRID_WINDOW_OVERSCAN_ROWS)
    expect(range.start).toBe(0)
    expect(range.end).toBe(range.endRow * 10)
  })

  it('滚到中段时窗口跟着走，且首尾都留 overscan', () => {
    // 滚过 100 行高 → 首行 100
    const range = visibleGridRange({ ...base, scrollTop: 100 * 130 })
    expect(range.startRow).toBe(100 - GRID_WINDOW_OVERSCAN_ROWS)
    expect(range.endRow).toBe(100 + 8 + GRID_WINDOW_OVERSCAN_ROWS)
    expect(range.start).toBe(range.startRow * 10)
  })

  it('列表上方还有内容（listTop > 0）时按内容坐标折算，不退回首行', () => {
    const range = visibleGridRange({ ...base, listTop: 400, scrollTop: 100 * 130 + 400 })
    expect(range.startRow).toBe(100 - GRID_WINDOW_OVERSCAN_ROWS)
  })

  it('窗口永远夹在总卡数之内，末行不会越界', () => {
    const range = visibleGridRange({ ...base, scrollTop: 1e9 })
    expect(range.end).toBe(3000)
    expect(range.start).toBeLessThanOrEqual(range.end)
    expect(range.endRow).toBe(300)
  })

  it('卡数不是列数整数倍时，最后一行的区间按实际卡数截断', () => {
    const range = visibleGridRange({ ...base, total: 3005, scrollTop: 1e9 })
    expect(range.end).toBe(3005)
    expect(range.endRow).toBe(301)
  })

  it('列数随窗口宽度变化：同一 scrollTop 下窗口行不变、卡片区间随列数缩放', () => {
    const narrow = visibleGridRange({ ...base, columns: 5, scrollTop: 50 * 130 })
    const wide = visibleGridRange({ ...base, columns: 20, scrollTop: 50 * 130 })
    expect(narrow.startRow).toBe(wide.startRow)
    expect(wide.end).toBe(wide.endRow * 20)
    expect(narrow.end).toBe(narrow.endRow * 5)
  })
})

describe('网格占位高度', () => {
  it('上下占位把窗口外的行补回来，三者相加等于整表高度', () => {
    const total = 3005
    const columns = 10
    const rowHeight = 130
    const totalRows = Math.ceil(total / columns)
    const { padTop, padBottom } = gridWindowPadding({
      columns,
      rowHeight,
      startRow: 20,
      endRow: 40,
      total
    })
    expect(padTop).toBe(20 * rowHeight)
    expect(padBottom).toBe((totalRows - 40) * rowHeight)
  })

  it('未量到行高时不占位（与未接入窗口化一致）', () => {
    expect(
      gridWindowPadding({ columns: 10, rowHeight: 0, startRow: 5, endRow: 9, total: 100 })
    ).toEqual({ padTop: 0, padBottom: 0 })
  })
})
