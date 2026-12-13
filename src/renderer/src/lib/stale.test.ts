import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  isStale,
  markAllStale,
  markFresh,
  markStale,
  RESOURCE_TTL_MS,
  shouldReloadOnActivation,
  type StaleActivation
} from './stale'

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

describe('stale · 页面激活状态机', () => {
  const state = (): StaleActivation => ({ initialized: false, inactiveSeen: false })

  it('首次 active 不刷新', () => {
    const s = state()
    expect(shouldReloadOnActivation(s, true)).toBe(false)
  })

  it('StrictMode setup→cleanup→setup 的重复 active 不刷新', () => {
    const s = state()
    expect(shouldReloadOnActivation(s, true)).toBe(false)
    // effect cleanup 本身不改变 active；随后第二次 setup 仍是 active=true。
    expect(shouldReloadOnActivation(s, true)).toBe(false)
    expect(s.inactiveSeen).toBe(false)
  })

  it('真正 inactive→active 只刷新一次，连续重放不重复刷新', () => {
    const s = state()
    shouldReloadOnActivation(s, true)
    expect(shouldReloadOnActivation(s, false)).toBe(false)
    expect(shouldReloadOnActivation(s, true)).toBe(true)
    expect(shouldReloadOnActivation(s, true)).toBe(false)

    expect(shouldReloadOnActivation(s, false)).toBe(false)
    expect(shouldReloadOnActivation(s, false)).toBe(false)
    expect(shouldReloadOnActivation(s, true)).toBe(true)
  })

  it('首挂时 active=false，之后第一次变 active 仍视为首跑', () => {
    const s = state()
    expect(shouldReloadOnActivation(s, false)).toBe(false)
    expect(shouldReloadOnActivation(s, true)).toBe(false)
  })
})
