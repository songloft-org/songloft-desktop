/**
 * 「切换主窗口形态时置顶跟着换」的单测 —— 钉住的是 `applyFormOnTop` 那条链：
 * 切到迷你条按 `miniAlwaysOnTop`（默认开），还原主界面按 `alwaysOnTop`（默认关）。
 *
 * 这是本项目第一个 import 主进程模块的单测：`window-form` → `windows` → `app-icon`
 * 都从 `electron` 导入值，node 环境里没有真 electron，所以 mock 掉它。
 * 这里钉的是**会被静默做错**的两件事：
 *   * 有人把 `applyFormOnTop` 的调用从 `enterMini` / `exitMini` 里挪走 → 迷你条不置顶；
 *   * 两种形态误读同一份设置（或默认值被改）→ 迷你条默认不浮在最上层，用户要去
 *     设置页里翻一圈才找得到原因。
 */

import { describe, expect, it, vi, type Mock } from 'vitest'
import type { BrowserWindow } from 'electron'

import { DEFAULT_SETTINGS } from '@shared/ipc'
import type { ConfigStore } from './store'
import { applyFormOnTop, setWindowForm } from './window-form'

/** 假窗口上需要被测试断言到的 mock 方法 */
type FakeWin = BrowserWindow & { setAlwaysOnTop: Mock }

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
let nextId = 0
function makeWin(): FakeWin {
  nextId += 1
  const win = {
    id: nextId,
    isDestroyed: () => false,
    isMaximized: () => false,
    unmaximize: vi.fn(),
    maximize: vi.fn(),
    getBounds: vi.fn(() => ({ x: 100, y: 100, width: 1080, height: 660 })),
    setBounds: vi.fn(),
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
  it('默认设置里迷你条就是置顶的（大窗口默认不置顶，两份各管各的）', () => {
    expect(DEFAULT_SETTINGS.miniAlwaysOnTop).toBe(true)
    expect(DEFAULT_SETTINGS.alwaysOnTop).toBe(false)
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

  it('还原主界面：置顶交还给 alwaysOnTop（默认 false，且不带 floating 级）', () => {
    const win = makeWin()
    setWindowForm(win, makeStore({}), 'mini')
    setWindowForm(win, makeStore({}), 'main')
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(false)
  })

  it('主界面本来置顶时，还原回去仍然置顶', () => {
    const win = makeWin()
    const store = makeStore({ alwaysOnTop: true })
    setWindowForm(win, store, 'mini')
    setWindowForm(win, store, 'main')
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true)
  })

  it('同一形态重复设置不会再次动窗口（formOf 相同直接返回）', () => {
    const win = makeWin()
    setWindowForm(win, makeStore({}), 'mini')
    win.setAlwaysOnTop.mockClear()
    setWindowForm(win, makeStore({}), 'mini')
    expect(win.setAlwaysOnTop).not.toHaveBeenCalled()
  })

  it('设置页改置顶后重落：按窗口当前形态读对应那份（迷你形态读 miniAlwaysOnTop）', () => {
    const win = makeWin()
    const store = makeStore({ miniAlwaysOnTop: true, alwaysOnTop: false })
    setWindowForm(win, store, 'mini')
    // 用户此刻关掉「迷你播放器置顶」—— index.ts 的 settingsPatch 走的就是这一句
    applyFormOnTop(win, makeStore({ miniAlwaysOnTop: false, alwaysOnTop: false }))
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(false, 'floating')
  })

  it('主形态下重落只认 alwaysOnTop，不受迷你那份影响', () => {
    const win = makeWin()
    applyFormOnTop(win, makeStore({ miniAlwaysOnTop: true, alwaysOnTop: false }))
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false)
  })
})
