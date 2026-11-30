import { describe, expect, it } from 'vitest'

import { countHidden, hiddenSongsTail, splitHidden } from './row-visibility'

const rows = [
  { id: 'a' },
  { id: 'b', hid: true },
  { id: 'c' },
  { id: 'd', hid: false },
  { id: 'e', hid: true }
]

describe('countHidden', () => {
  it('只数 hid 为真的（false / 缺省都不算）', () => {
    expect(countHidden(rows)).toBe(2)
    expect(countHidden([])).toBe(0)
    expect(countHidden([{ id: 'x' }, { id: 'y', hid: false }])).toBe(0)
  })
})

describe('splitHidden', () => {
  it('不显示隐藏时：列表里没有它们，但数量要对得上', () => {
    const { visible, hidden } = splitHidden(rows, false)

    expect(visible.map((row) => row.id)).toEqual(['a', 'c', 'd'])
    expect(hidden).toBe(2)
  })

  it('显示隐藏时：全都在列表里，数量照旧（页脚要说「已显示 N 首」）', () => {
    const { visible, hidden } = splitHidden(rows, true)

    expect(visible.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(hidden).toBe(2)
  })

  it('不改原数组（调用方拿到的是一份新列表）', () => {
    const source = [{ id: 'a', hid: true }]
    const { visible } = splitHidden(source, true)

    expect(visible).not.toBe(source)
    expect(visible).toEqual(source)
  })

  it('全都是隐藏的：可见列表为空，数量是总数', () => {
    const { visible, hidden } = splitHidden([{ id: 'a', hid: true }], false)

    expect(visible).toEqual([])
    expect(hidden).toBe(1)
  })
})

describe('hiddenSongsTail', () => {
  it('没有隐藏歌曲时什么都不写（不留一个孤零零的分隔点）', () => {
    expect(hiddenSongsTail(0, false)).toBe('')
    expect(hiddenSongsTail(0, true)).toBe('')
  })

  it('收起时是「另有 N 首 · 点眼睛显示」', () => {
    expect(hiddenSongsTail(3, false)).toBe(' · 另有 3 首隐藏歌曲 · 点眼睛显示')
  })

  it('展开时说明这些行就在列表里、只是淡显', () => {
    expect(hiddenSongsTail(3, true)).toBe(' · 已显示 3 首隐藏歌曲（淡显并打标）')
  })
})
