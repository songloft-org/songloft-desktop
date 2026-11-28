import { describe, expect, it } from 'vitest'

import { clampLineIndex, lineIndexAtY, wheelToPixels, type LineRectLike } from './lyric-scrub'

const rects: LineRectLike[] = [
  { top: 10, bottom: 40 },
  { top: 55, bottom: 85 },
  { top: 100, bottom: 130 }
]

describe('lineIndexAtY', () => {
  it('落在行内取该行，空隙取中心最近的一行', () => {
    expect(lineIndexAtY(rects, 25)).toBe(0)
    expect(lineIndexAtY(rects, 68)).toBe(1)
    expect(lineIndexAtY(rects, 47)).toBe(0)
    expect(lineIndexAtY(rects, 48)).toBe(1)
    expect(lineIndexAtY(rects, 52)).toBe(1)
  })

  it('越过首尾钳到两端', () => {
    expect(lineIndexAtY(rects, -100)).toBe(0)
    expect(lineIndexAtY(rects, 999)).toBe(2)
  })

  it('空列表返回 -1', () => {
    expect(lineIndexAtY([], 20)).toBe(-1)
  })
})

describe('wheelToPixels', () => {
  it('像素模式原样返回，行模式按行高换算，页模式按十行换算', () => {
    expect(wheelToPixels(120, 0, 24)).toBe(120)
    expect(wheelToPixels(3, 1, 24)).toBe(72)
    expect(wheelToPixels(1, 2, 24)).toBe(240)
  })

  it('行高缺失时给一个兜底值，不返回 NaN', () => {
    expect(wheelToPixels(2, 1, 0)).toBe(40)
    expect(wheelToPixels(Number.NaN, 0, 24)).toBe(0)
  })
})

describe('clampLineIndex', () => {
  it('夹到有效范围，空列表返回 -1', () => {
    expect(clampLineIndex(-5, 3)).toBe(0)
    expect(clampLineIndex(9, 3)).toBe(2)
    expect(clampLineIndex(1, 0)).toBe(-1)
  })
})
