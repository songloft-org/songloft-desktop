import { describe, expect, it } from 'vitest'

import { pageCount, pageIndex, pageOffset } from './carousel'

describe('pageCount · 一屏一页', () => {
  it('宽度未知 / 0 宽按 1 页（隐藏的页面槽就是 0 宽）', () => {
    expect(pageCount(0, 0)).toBe(1)
    expect(pageCount(1200, 0)).toBe(1)
    expect(pageCount(Number.NaN, 800)).toBe(1)
  })

  it('刚好一屏、只多 1px 都算 1 页（抵掉亚像素舍入）', () => {
    expect(pageCount(800, 800)).toBe(1)
    expect(pageCount(801, 800)).toBe(1)
  })

  it('真溢出时按一屏进位', () => {
    expect(pageCount(900, 800)).toBe(2)
    expect(pageCount(1600, 800)).toBe(2)
    expect(pageCount(1601, 800)).toBe(2)
    expect(pageCount(2000, 800)).toBe(3)
    expect(pageCount(2401, 800)).toBe(3)
  })
})

describe('pageOffset · 每页一屏，最后一页夹紧', () => {
  it('正常页偏移', () => {
    expect(pageOffset(0, 800, 2000)).toBe(0)
    expect(pageOffset(1, 800, 2000)).toBe(800)
    expect(pageOffset(2, 800, 2000)).toBe(1200) // 最后一页锚点 = scrollWidth - viewport
  })

  it('越界页码夹到首尾', () => {
    expect(pageOffset(99, 800, 2000)).toBe(1200)
    expect(pageOffset(-3, 800, 2000)).toBe(0)
  })

  it('0 宽 / 不可滚都给 0', () => {
    expect(pageOffset(2, 0, 2000)).toBe(0)
    expect(pageOffset(2, 800, 600)).toBe(0)
  })
})

describe('pageIndex · 取最近的页锚点', () => {
  it('最后一页短一截也能点亮', () => {
    expect(pageIndex(0, 800, 3, 2000)).toBe(0)
    expect(pageIndex(790, 800, 3, 2000)).toBe(1)
    expect(pageIndex(1200, 800, 3, 2000)).toBe(2)
    expect(pageIndex(9999, 800, 3, 2000)).toBe(2)
    expect(pageIndex(-50, 800, 3, 2000)).toBe(0)
  })

  it('单页 / 0 宽恒为第 0 页', () => {
    expect(pageIndex(0, 0, 1, 0)).toBe(0)
    expect(pageIndex(400, 800, 1, 800)).toBe(0)
  })
})
