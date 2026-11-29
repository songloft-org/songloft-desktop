import { describe, expect, it } from 'vitest'

import { normalizePaneViewModes, PANE_VIEW_DEFAULT } from './ipc'

describe('normalizePaneViewModes', () => {
  it('合法记录原样收下', () => {
    expect(normalizePaneViewModes({ library: 'fold', liked: 'grid' })).toEqual({
      library: 'fold',
      liked: 'grid'
    })
  })

  it('非对象（字符串 / 数组 / null / undefined）整份丢弃 → 空', () => {
    for (const bad of ['grid', ['list'], null, undefined, 42]) {
      expect(normalizePaneViewModes(bad)).toEqual({})
    }
  })

  it('未知键剔除，合法键保留', () => {
    expect(normalizePaneViewModes({ home: 'grid', recent: 'grid' })).toEqual({ recent: 'grid' })
  })

  it('非法档位逐键剔除（liked 没有 fold；值必须是已知字符串）', () => {
    expect(normalizePaneViewModes({ liked: 'fold', library: 'fold', playlist: 'cards' })).toEqual({
      library: 'fold'
    })
  })

  it('空对象 → 空（消费端按 PANE_VIEW_DEFAULT 回默认档）', () => {
    expect(normalizePaneViewModes({})).toEqual({})
    expect(PANE_VIEW_DEFAULT).toBe('list')
  })
})
