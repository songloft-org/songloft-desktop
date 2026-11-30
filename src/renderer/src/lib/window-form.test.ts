import { describe, expect, it } from 'vitest'

import { initialWindowFormFromSearch } from './window-form'

describe('主窗口初始形态', () => {
  it('没有参数时是主形态', () => {
    expect(initialWindowFormFromSearch('')).toBe('main')
    expect(initialWindowFormFromSearch('?foo=bar')).toBe('main')
  })

  it('?form=mini 进迷你形态', () => {
    expect(initialWindowFormFromSearch('?form=mini')).toBe('mini')
    expect(initialWindowFormFromSearch('?foo=bar&form=mini')).toBe('mini')
  })

  it('认不出来的值一律回主形态', () => {
    expect(initialWindowFormFromSearch('?form=main')).toBe('main')
    expect(initialWindowFormFromSearch('?form=MINI')).toBe('main')
    expect(initialWindowFormFromSearch('?form=')).toBe('main')
  })
})
