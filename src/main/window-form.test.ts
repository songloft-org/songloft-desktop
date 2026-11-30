/**
 * 「切换主窗口形态时置顶跟着换」的单测 —— 钉住的是 `applyFormOnTop` 那条链：
 * 切到迷你条按 `miniAlwaysOnTop`（默认开），还原主界面**恒不置顶**（主窗口置顶设置已移除）。
 *
 * 这是本项目第一个 import 主进程模块的单测：`window-form` → `windows` → `app-icon`
 * 都从 `electron` 导入值，node 环境里没有真 electron，所以 mock 掉它。
 * 这里钉的是**会被静默做错**的两件事：
 *   * 有人把 `applyFormOnTop` 的调用从 `enterMini` / `exitMini` 里挪走 → 迷你条不置顶；
 *   * 还原主界面时忘了把迷你条的置顶摘掉 → 大窗口浮在最上层赶不走。
 */

import { describe, expect, it, vi, type Mock } from 'vitest'
import type { BrowserWindow } from 'electron'

import { DEFAULT_SETTINGS } from '@shared/ipc'
import type { ConfigStore } from './store'
import { applyFormOnTop, setWindowForm, setWindowLoginLock } from './window-form'

/** 假窗口上需要被测试断言到的 mock 方法 */
type FakeWin = BrowserWindow & { setAlwaysOnTop: Mock; setBounds: Mock; maximize: Mock }

vi.mock('electron', () => ({
  // exitMini 用它拿 workArea 来松最大尺寸上限
  screen: {
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } })
  },
  // windows.ts / app-icon.ts 顶层 import 的值：本测试不真正走创建窗口那条路，给个壳即可
  BrowserWindow: class {},
  app: { getAppPath: () => '' },
  shell: {},
  nativeImage: { createFromPath: () => ({ isEmpty: () => true }) }
}))

/**
 * 假窗口：只实现 window-form 会碰到的方法。
 * ★ 每个用例拿一个**不同 id** 的实例 —— window-form 的形态记账是模块级 Map，
 *   同 id 复用会把上一个用例的形态带进来。
 */
const MAIN_BOUNDS = { x: 100, y: 100, width: 1080, height: 660 }

let nextId = 0
function makeWin(options: { maximized?: boolean } = {}): FakeWin {
  nextId += 1
  let maximized = options.maximized ?? false
  let current = { ...MAIN_BOUNDS }
  const win = {
    id: nextId,
    isDestroyed: () => false,
    isMaximized: () => maximized,
    unmaximize: vi.fn(() => {
      maximized = false
    }),
    maximize: vi.fn(() => {
      maximized = true
    }),
    getBounds: vi.fn(() => ({ ...current })),
    // 登录锁用它记「原尺寸」：最大化态下也该给还原尺寸
    getNormalBounds: vi.fn(() => ({ ...MAIN_BOUNDS })),
    setBounds: vi.fn((bounds: typeof MAIN_BOUNDS) => {
      current = { ...current, ...bounds }
    }),
    setResizable: vi.fn(),
    setMinimumSize: vi.fn(),
    setMaximumSize: vi.fn(),
    setMaximizable: vi.fn(),
    setFullScreenable: vi.fn(),
    setAlwaysOnTop: vi.fn(),
    setVisibleOnAllWorkspaces: vi.fn(),
    on: vi.fn(),
    removeListener: vi.fn()
  } as unknown as FakeWin
  return win
}

function makeStore(overrides: Partial<typeof DEFAULT_SETTINGS>): ConfigStore {
  return { getSettings: () => ({ ...DEFAULT_SETTINGS, ...overrides }) } as unknown as ConfigStore
}

describe('切换形态时的置顶', () => {
  it('默认设置里迷你条就是置顶的', () => {
    expect(DEFAULT_SETTINGS.miniAlwaysOnTop).toBe(true)
  })

  it('切到迷你形态：按 miniAlwaysOnTop 置顶（floating 级），默认即 true', () => {
    const win = makeWin()
    setWindowForm(win, makeStore({}), 'mini')
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true, 'floating')
  })

  it('用户在设置里关掉迷你置顶时，切迷你形态就不再置顶', () => {
    const win = makeWin()
    setWindowForm(win, makeStore({ miniAlwaysOnTop: false }), 'mini')
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false, 'floating')
  })

  it('还原主界面：恒不置顶（把迷你条那份摘掉，且不带 floating 级）', () => {
    const win = makeWin()
    setWindowForm(win, makeStore({}), 'mini')
    setWindowForm(win, makeStore({}), 'main')
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(false)
  })

  it('同一形态重复设置不会再次动窗口（formOf 相同直接返回）', () => {
    const win = makeWin()
    setWindowForm(win, makeStore({}), 'mini')
    win.setAlwaysOnTop.mockClear()
    setWindowForm(win, makeStore({}), 'mini')
    expect(win.setAlwaysOnTop).not.toHaveBeenCalled()
  })

  it('设置页改迷你置顶后重落：按窗口当前形态读对应那份（迷你形态读 miniAlwaysOnTop）', () => {
    const win = makeWin()
    const store = makeStore({ miniAlwaysOnTop: true })
    setWindowForm(win, store, 'mini')
    // 用户此刻关掉「迷你播放器置顶」—— index.ts 的 settingsPatch 走的就是这一句
    applyFormOnTop(win, makeStore({ miniAlwaysOnTop: false }))
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(false, 'floating')
  })

  it('主形态下重落恒不置顶，不受迷你那份影响', () => {
    const win = makeWin()
    applyFormOnTop(win, makeStore({ miniAlwaysOnTop: true }))
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false)
  })
})

/**
 * 登录页固定尺寸：进去换成 1024×680 并锁死，离开（登录成功 / 本地使用）还原原尺寸。
 *
 * 工作区 mock 是 1920×1040，所以 1024×680 居中后落在 (448, 180)。
 */
describe('登录页固定尺寸', () => {
  const LOGIN_BOUNDS = { x: 448, y: 180, width: 1024, height: 680 }

  it('进登录页：窗口摆到 1024×680，并锁死缩放与最大化', () => {
    const win = makeWin()
    setWindowLoginLock(win, true)
    expect(win.setBounds).toHaveBeenCalledWith(LOGIN_BOUNDS)
    expect(win.setResizable).toHaveBeenLastCalledWith(false)
    expect(win.setMaximizable).toHaveBeenCalledWith(false)
    expect(win.setFullScreenable).toHaveBeenCalledWith(false)
  })

  it('离开登录页：延迟一拍后还原进登录页之前那份尺寸', () => {
    vi.useFakeTimers()
    try {
      const win = makeWin()
      setWindowLoginLock(win, true)
      win.setBounds.mockClear()

      setWindowLoginLock(win, false)
      // 解锁是延迟的：StrictMode 的 false/true 连发要靠这一拍躲掉
      expect(win.setBounds).not.toHaveBeenCalled()

      vi.runOnlyPendingTimers()
      expect(win.setBounds).toHaveBeenCalledWith(MAIN_BOUNDS)
      expect(win.setResizable).toHaveBeenLastCalledWith(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('最大化状态进来：先退出最大化，离开时再最大化回去', () => {
    vi.useFakeTimers()
    try {
      const win = makeWin({ maximized: true })
      setWindowLoginLock(win, true)
      expect(win.unmaximize).toHaveBeenCalled()
      expect(win.setBounds).toHaveBeenCalledWith(LOGIN_BOUNDS)

      win.maximize.mockClear()
      setWindowLoginLock(win, false)
      vi.runOnlyPendingTimers()
      expect(win.maximize).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('StrictMode 的 true/false/true 连发不会闪回原尺寸', () => {
    vi.useFakeTimers()
    try {
      const win = makeWin()
      setWindowLoginLock(win, true)
      setWindowLoginLock(win, false)
      setWindowLoginLock(win, true)

      win.setBounds.mockClear()
      vi.runOnlyPendingTimers()
      // 悬挂的那次还原已被取消；窗口仍停在登录尺寸上
      expect(win.setBounds).not.toHaveBeenCalledWith(MAIN_BOUNDS)
    } finally {
      vi.useRealTimers()
    }
  })
})
