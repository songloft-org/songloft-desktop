/**
 * 托盘事件接线的单测 —— 钉住 issue #28 的回归线。
 *
 * Windows / macOS 上双击托盘图标，第二击被系统识别为原生 'double-click' 事件，
 * 不是第二次 'click' —— 旧版只绑 'click' 靠 400ms 计数凑两次，双击永远凑不齐
 * （表现为：双击不弹主界面，快速三连击才歪打正着）。这里钉的是**会被静默做错**的事：
 *   * 'click' 与 'double-click' 两个事件都要接线，缺一个 Windows 双击就死；
 *   * 两条事件各转给对应的回调，double-click 不经过 click 的计数判定。
 */

import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'

import { createTray, type TrayDeps } from './tray'

/** 假 Tray 上需要被测试断言到的形状 */
interface FakeTray {
  handlers: Map<string, () => void>
  setToolTip: Mock
  setContextMenu: Mock
}

/** vi.mock 工厂（被提升到 import 之前执行）里创建的实例都进这里，测试据此触发事件 */
const { trayInstances } = vi.hoisted(() => ({ trayInstances: [] as FakeTray[] }))

vi.mock('electron', () => {
  class Tray {
    handlers = new Map<string, () => void>()
    setToolTip = vi.fn()
    setContextMenu = vi.fn()
    constructor(_image: unknown) {
      trayInstances.push(this)
    }
    on(event: string, handler: () => void): void {
      this.handlers.set(event, handler)
    }
  }
  return {
    Tray,
    Menu: { buildFromTemplate: (items: unknown) => ({ items }) },
    app: { getAppPath: () => '/fake/app' },
    nativeImage: {
      createEmpty: () => ({ addRepresentation: vi.fn() }),
      createFromPath: () => ({ isEmpty: () => false, toPNG: () => Buffer.alloc(0) })
    }
  }
})

// buildTrayImage 靠 existsSync 找托盘图（build/tray-22.png 等），测试里一律当「图存在」
vi.mock('node:fs', () => ({ existsSync: () => true }))

function makeDeps() {
  const deps = {
    onCommand: vi.fn(),
    onActivate: vi.fn(),
    onDoubleClick: vi.fn(),
    windowItem: vi.fn(() => ({ label: '隐藏主窗口', click: vi.fn() })),
    onQuit: vi.fn()
  }
  return deps satisfies TrayDeps
}

function lastTray(): FakeTray {
  const tray = trayInstances[trayInstances.length - 1]
  if (!tray) throw new Error('createTray 没有创建出托盘实例')
  return tray
}

describe('托盘事件接线（issue #28）', () => {
  beforeEach(() => {
    trayInstances.length = 0
  })

  it("createTray 同时注册 'click' 与 'double-click' —— 缺后者 Windows 双击就死", () => {
    expect(createTray(makeDeps())).not.toBeNull()
    const tray = lastTray()
    expect(tray.handlers.has('click')).toBe(true)
    expect(tray.handlers.has('double-click')).toBe(true)
  })

  it("'click' 转给 onActivate（Linux 上双击靠它计数判定）", () => {
    const deps = makeDeps()
    createTray(deps)
    lastTray().handlers.get('click')?.()
    expect(deps.onActivate).toHaveBeenCalledTimes(1)
    expect(deps.onDoubleClick).not.toHaveBeenCalled()
  })

  it("'double-click' 直达 onDoubleClick，不经过 click 计数", () => {
    const deps = makeDeps()
    createTray(deps)
    lastTray().handlers.get('double-click')?.()
    expect(deps.onDoubleClick).toHaveBeenCalledTimes(1)
    expect(deps.onActivate).not.toHaveBeenCalled()
  })
})
