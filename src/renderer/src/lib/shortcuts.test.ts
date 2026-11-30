import { describe, expect, it } from 'vitest'

import { resolveShortcut, type ShortcutContext, type ShortcutKeyEvent } from './shortcuts'

const context = (over: Partial<ShortcutContext> = {}): ShortcutContext => ({
  typing: false,
  interactive: false,
  authenticated: true,
  windowForm: 'main',
  ...over
})

const key = (over: Partial<ShortcutKeyEvent>): ShortcutKeyEvent => ({
  key: 'a',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...over
})

describe('应用级导航', () => {
  it('Ctrl+F 聚焦搜索（输入框里也接管，未登录不接管）', () => {
    expect(resolveShortcut(key({ key: 'f', ctrlKey: true }), context())).toBe('focus-search')
    expect(resolveShortcut(key({ key: 'F', metaKey: true }), context({ typing: true }))).toBe(
      'focus-search'
    )
    expect(
      resolveShortcut(key({ key: 'f', ctrlKey: true }), context({ authenticated: false }))
    ).toBe(null)
    expect(resolveShortcut(key({ key: 'f', ctrlKey: true }), context({ windowForm: 'mini' }))).toBe(
      null
    )
  })

  it('Ctrl+L 开关桌面歌词窗', () => {
    expect(resolveShortcut(key({ key: 'l', ctrlKey: true }), context({ typing: true }))).toBe(
      'toggle-lyrics'
    )
  })

  it('Alt+← 后退；迷你形态里不后退', () => {
    expect(
      resolveShortcut(key({ key: 'ArrowLeft', altKey: true }), context({ typing: true }))
    ).toBe('back')
    expect(
      resolveShortcut(key({ key: 'ArrowLeft', altKey: true }), context({ windowForm: 'mini' }))
    ).toBe(null)
  })
})

describe('播放控制', () => {
  it('Ctrl+←/→ 切歌；输入框里让开（按词移动光标）', () => {
    expect(resolveShortcut(key({ key: 'ArrowRight', ctrlKey: true }), context())).toBe('next')
    expect(resolveShortcut(key({ key: 'ArrowLeft', ctrlKey: true }), context())).toBe('prev')
    expect(
      resolveShortcut(key({ key: 'ArrowRight', ctrlKey: true }), context({ typing: true }))
    ).toBe(null)
  })

  it('空格播放 / 暂停；按钮与输入框上让开', () => {
    expect(resolveShortcut(key({ key: ' ' }), context())).toBe('play-pause')
    expect(resolveShortcut(key({ key: 'Space', code: 'Space' }), context())).toBe('play-pause')
    expect(resolveShortcut(key({ key: ' ' }), context({ typing: true }))).toBe(null)
    expect(resolveShortcut(key({ key: ' ' }), context({ interactive: true }))).toBe(null)
  })

  it('↑/↓ 调音量', () => {
    expect(resolveShortcut(key({ key: 'ArrowUp' }), context())).toBe('volume-up')
    expect(resolveShortcut(key({ key: 'ArrowDown' }), context())).toBe('volume-down')
    expect(resolveShortcut(key({ key: 'ArrowUp' }), context({ interactive: true }))).toBe(null)
  })

  it('f 收藏当前曲；Ctrl+F 是聚焦搜索，Alt+F 不算', () => {
    expect(resolveShortcut(key({ key: 'f' }), context())).toBe('favorite')
    expect(resolveShortcut(key({ key: 'f', ctrlKey: true }), context())).toBe('focus-search')
    expect(resolveShortcut(key({ key: 'f', altKey: true }), context())).toBe(null)
  })
})

describe('让开', () => {
  it('Escape 归满窗播放，不在全局处理', () => {
    expect(resolveShortcut(key({ key: 'Escape' }), context())).toBe(null)
  })

  it('别处 preventDefault 过的一律不接（菜单 / 滑条）', () => {
    expect(resolveShortcut(key({ key: 'ArrowUp', defaultPrevented: true }), context())).toBe(null)
    expect(resolveShortcut(key({ key: ' ', defaultPrevented: true }), context())).toBe(null)
  })
})
