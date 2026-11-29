import { describe, expect, it, vi } from 'vitest'

// 只测纯解析函数；mock 掉 useSettings（它引 '@/lib/color'，vitest 链上解析不了该别名）
vi.mock('./useSettings', () => ({ useSettings: () => ({}) }))

import { resolvePaneView } from './usePaneView'

describe('resolvePaneView', () => {
  it('override 优先（程序性改显压过缓存）', () => {
    expect(resolvePaneView('library', 'fold', 'list')).toBe('list')
    expect(resolvePaneView('library', 'grid', 'grid')).toBe('grid')
  })

  it('缓存合法且无 override → 用缓存', () => {
    expect(resolvePaneView('library', 'fold', null)).toBe('fold')
    expect(resolvePaneView('recent', 'grid', null)).toBe('grid')
  })

  it('缓存缺失（settings 未加载 / 该页没切过）→ 默认档 list', () => {
    expect(resolvePaneView('liked', undefined, null)).toBe('list')
  })

  it('缓存非法（坏档位 / 该页不支持的档位）→ 默认档，不抛错', () => {
    expect(resolvePaneView('liked', 'fold', null)).toBe('list') // fold 只有曲库有
    expect(resolvePaneView('recent', 'cards', null)).toBe('list')
    expect(resolvePaneView('playlist', null, null)).toBe('list')
  })

  it('override 非法时被忽略，落到缓存 / 默认档', () => {
    expect(resolvePaneView('liked', 'grid', 'fold' as never)).toBe('grid')
    expect(resolvePaneView('liked', undefined, 'fold' as never)).toBe('list')
  })
})
