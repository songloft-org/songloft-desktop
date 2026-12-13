import { describe, expect, it } from 'vitest'

import {
  guestFallback,
  navIdOf,
  restorableOf,
  routeOfNav,
  routeOfRestorable,
  slotOf,
  startupRestoreRoute
} from './route'

describe('页面槽', () => {
  it('曲库四种内容共用一槽', () => {
    expect(slotOf({ name: 'library' })).toBe('library')
    expect(slotOf({ name: 'folders', path: '/music' })).toBe('library')
    expect(slotOf({ name: 'radio' })).toBe('library')
    expect(slotOf({ name: 'local' })).toBe('library')
  })

  it('歌单网格与详情共用一槽', () => {
    expect(slotOf({ name: 'playlists' })).toBe('playlists')
    expect(slotOf({ name: 'playlist', id: 3 })).toBe('playlists')
  })
})

describe('侧栏高亮', () => {
  it('曲库四种内容都点亮「曲库」，收藏对应 liked', () => {
    expect(navIdOf({ name: 'folders', path: '' })).toBe('library')
    expect(navIdOf({ name: 'local' })).toBe('library')
    expect(navIdOf({ name: 'radio' })).toBe('library')
    expect(navIdOf({ name: 'favorites' })).toBe('liked')
  })

  it('PaneId 转路由是往返一致的（曲库那一份按 library 落地）', () => {
    expect(routeOfNav('liked')).toEqual({ name: 'favorites' })
    expect(routeOfNav('library')).toEqual({ name: 'library' })
    expect(navIdOf(routeOfNav('recent'))).toBe('recent')
  })
})

describe('落盘恢复', () => {
  it('曲库四种内容都记成 library，过路页不记', () => {
    expect(restorableOf({ name: 'folders', path: '/music' })).toBe('library')
    expect(restorableOf({ name: 'radio' })).toBe('library')
    expect(restorableOf({ name: 'settings' })).toBeNull()
    expect(restorableOf({ name: 'search' })).toBeNull()
  })

  it('免登录时服务器页恢复成本地那一份', () => {
    expect(routeOfRestorable('library', true)).toEqual({ name: 'library' })
    expect(routeOfRestorable('library', false)).toEqual({ name: 'local' })
    expect(routeOfRestorable('home', false)).toEqual({ name: 'local' })
    expect(routeOfRestorable('recent', false)).toEqual({ name: 'recent' })
  })
})

describe('启动路由裁决', () => {
  it('就绪前返回 undefined，禁止提前挂载默认首页', () => {
    expect(
      startupRestoreRoute({ ready: false, startup: 0, lastPane: 'library', authed: true })
    ).toBeUndefined()
  })

  it('打开首页或没有可恢复页时返回 null', () => {
    expect(
      startupRestoreRoute({ ready: true, startup: 1, lastPane: 'library', authed: true })
    ).toBeNull()
    expect(
      startupRestoreRoute({ ready: true, startup: 0, lastPane: null, authed: true })
    ).toBeNull()
  })

  it('恢复上次页面，并按登录态应用本地回退', () => {
    expect(
      startupRestoreRoute({ ready: true, startup: 0, lastPane: 'library', authed: true })
    ).toEqual({ name: 'library' })
    expect(
      startupRestoreRoute({ ready: true, startup: 0, lastPane: 'playlists', authed: false })
    ).toEqual({ name: 'playlists' })
    expect(
      startupRestoreRoute({ ready: true, startup: 0, lastPane: 'home', authed: false })
    ).toEqual({ name: 'local' })
  })
})

describe('免登录守卫', () => {
  it('读后端的页面让开，本地 / 最近 / 设置可以留', () => {
    expect(guestFallback({ name: 'library' }, false)).toEqual({ name: 'local' })
    expect(guestFallback({ name: 'playlist', id: 1 }, false)).toEqual({ name: 'local' })
    expect(guestFallback({ name: 'local' }, false)).toBeNull()
    expect(guestFallback({ name: 'recent' }, false)).toBeNull()
    expect(guestFallback({ name: 'settings' }, false)).toBeNull()
  })

  it('已登录时一律不让开', () => {
    expect(guestFallback({ name: 'search' }, true)).toBeNull()
  })
})
