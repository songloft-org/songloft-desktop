import { describe, expect, it } from 'vitest'
import { isFirstLoad } from './first-load'

describe('isFirstLoad', () => {
  it('首屏在途且手上一无所有时显示骨架', () => {
    expect(isFirstLoad(true, 0)).toBe(true)
  })

  it('加载完成（哪怕结果是空列表）不再显示骨架，空态文案接管', () => {
    expect(isFirstLoad(false, 0)).toBe(false)
  })

  it('刷新 / 保活切回时手上还有旧数据，在途也不闪回骨架', () => {
    expect(isFirstLoad(true, 12)).toBe(false)
  })
})
