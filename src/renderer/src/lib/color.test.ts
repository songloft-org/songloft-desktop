import { describe, expect, it } from 'vitest'

import { averageRelativeLuminance } from './color'

/** 2×1 像素：[r,g,b,a, r,g,b,a] */
function pixels(...colors: number[][]): Uint8ClampedArray {
  return new Uint8ClampedArray(colors.flat())
}

describe('averageRelativeLuminance', () => {
  it('黑 / 白分别是 0 / 1，中灰接近 WCAG 值', () => {
    expect(averageRelativeLuminance(pixels([0, 0, 0, 255]))).toBe(0)
    expect(averageRelativeLuminance(pixels([255, 255, 255, 255]))).toBe(1)
    expect(averageRelativeLuminance(pixels([128, 128, 128, 255]))).toBeCloseTo(0.216, 2)
  })

  it('透明像素不计入平均', () => {
    expect(averageRelativeLuminance(pixels([0, 0, 0, 255], [255, 255, 255, 0]))).toBe(0)
  })

  it('全透明返回 null', () => {
    expect(averageRelativeLuminance(pixels([255, 255, 255, 0]))).toBeNull()
    expect(averageRelativeLuminance(new Uint8ClampedArray(0))).toBeNull()
  })
})
