import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isStale, markAllStale, markFresh, markStale, RESOURCE_TTL_MS } from './stale'

describe('stale · 页面数据新鲜度登记表', () => {
  beforeEach(() => {
    markAllStale()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-24T11:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('未登记的键一律视为过期', () => {
    expect(isStale('nobody')).toBe(true)
  })

  it('markFresh 后 TTL 内不再过期', () => {
    markFresh('liked')
    expect(isStale('liked')).toBe(false)
    vi.advanceTimersByTime(RESOURCE_TTL_MS - 1)
    expect(isStale('liked')).toBe(false)
  })

  it('超过 TTL 后过期（下次回页触发静默重拉）', () => {
    markFresh('liked')
    vi.advanceTimersByTime(RESOURCE_TTL_MS + 1)
    expect(isStale('liked')).toBe(true)
  })

  it('自定义 ttl 生效', () => {
    markFresh('recent')
    vi.advanceTimersByTime(30_000)
    expect(isStale('recent', 60_000)).toBe(false)
    vi.advanceTimersByTime(31_000)
    expect(isStale('recent', 60_000)).toBe(true)
  })

  it('markStale 立即作废（手动刷新 / 写操作路径）', () => {
    markFresh('playlists')
    expect(isStale('playlists')).toBe(false)
    markStale('playlists')
    expect(isStale('playlists')).toBe(true)
  })
})
