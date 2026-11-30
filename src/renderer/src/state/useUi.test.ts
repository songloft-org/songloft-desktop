/**
 * 路由与后退栈。
 *
 * 这几条是全应用「返回上一页」的地基：`navigate` 什么时候压历史、什么时候不压，
 * 比任何页面自己的状态都更容易写错 —— 压多了 Alt+← 会退到扩展面 / 重复页，
 * 压少了则退不回歌单列表与文件夹的上一级。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { routeFromPath, useUi } from './useUi'

const reset = (): void => {
  useUi.setState({
    surface: 'native',
    nativeRoute: { name: 'home' },
    extensionRoute: { name: 'extensions', pane: 'manage' },
    history: [],
    fullPlayer: false
  })
}

describe('useUi 路由', () => {
  beforeEach(reset)

  it('navigate 写路由并把上一页压进历史', () => {
    useUi.getState().navigate({ name: 'library' })
    expect(useUi.getState().nativeRoute).toEqual({ name: 'library' })
    expect(useUi.getState().history).toEqual([{ name: 'home' }])
  })

  it('同一条路由重复点不压历史', () => {
    useUi.getState().navigate({ name: 'library' })
    useUi.getState().navigate({ name: 'library' })
    expect(useUi.getState().history).toEqual([{ name: 'home' }])
  })

  it('文件夹逐级进入会逐级压栈，back 逐级退回', () => {
    const { navigate, back } = useUi.getState()
    navigate({ name: 'library' })
    navigate({ name: 'folders', path: '' })
    navigate({ name: 'folders', path: '/music' })
    navigate({ name: 'folders', path: '/music/陈屿' })

    back()
    expect(useUi.getState().nativeRoute).toEqual({ name: 'folders', path: '/music' })
    back()
    expect(useUi.getState().nativeRoute).toEqual({ name: 'folders', path: '' })
    back()
    expect(useUi.getState().nativeRoute).toEqual({ name: 'library' })
  })

  it('从扩展面点回原生页不算一步，也不清空原生面的历史', () => {
    const { navigate } = useUi.getState()
    navigate({ name: 'library' })
    navigate({ name: 'extensions', pane: 'manage' })
    navigate({ name: 'playlists' })

    expect(useUi.getState().surface).toBe('native')
    expect(useUi.getState().history).toEqual([{ name: 'home' }])
  })

  it('在扩展面按后退先切回原生面，且不消费历史', () => {
    const { navigate, back } = useUi.getState()
    navigate({ name: 'library' })
    navigate({ name: 'extensions', pane: 'store' })

    back()
    expect(useUi.getState().surface).toBe('native')
    expect(useUi.getState().nativeRoute).toEqual({ name: 'library' })
    expect(useUi.getState().history).toEqual([{ name: 'home' }])
  })

  it('setNativeRoute 只钉落点：不进历史也不换面', () => {
    useUi.getState().navigate({ name: 'extensions', pane: 'manage' })
    useUi.getState().setNativeRoute({ name: 'local' })

    expect(useUi.getState().surface).toBe('extensions')
    expect(useUi.getState().nativeRoute).toEqual({ name: 'local' })
    expect(useUi.getState().history).toEqual([])
  })

  it('历史超过 40 条时只留最近的 40 条', () => {
    for (let i = 1; i <= 45; i += 1) {
      useUi.getState().navigate({ name: 'folders', path: `/d${i}` })
    }
    expect(useUi.getState().history).toHaveLength(40)
  })

  it('back 在历史为空时什么都不做', () => {
    useUi.getState().back()
    expect(useUi.getState().nativeRoute).toEqual({ name: 'home' })
  })
})

describe('routeFromPath', () => {
  it('把菜单路径映射成路由', () => {
    expect(routeFromPath('/settings')).toEqual({ name: 'settings' })
    expect(routeFromPath('/settings/play')).toEqual({ name: 'settings' })
    expect(routeFromPath('/home')).toEqual({ name: 'home' })
    expect(routeFromPath('/library')).toEqual({ name: 'library' })
    expect(routeFromPath('/nope')).toBeNull()
  })
})
