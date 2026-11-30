/**
 * 单测用的**最小 DOM / 媒体元素垫片** —— 只为 `state/player-core` 那一条接线服务。
 *
 * ★ 为什么不引 jsdom：这里需要的不是「一个像浏览器的环境」，而是**能手动触发事件、能控制
 *   `play()` 成败**的媒体元素 —— jsdom 的 `HTMLMediaElement.play()` 本来就是未实现的桩，
 *   而且它给不了「这次 play 被拒」这种时序。手写 40 行反而更小、更可控，也不用给仓库加一个
 *   带着几十个传递依赖的测试环境包（见 AGENTS.md §2 的态度）。
 *
 * ★ 为什么垫片是「装到 globalThis 上」而不是参数注入：`player-core` 在**模块求值那一刻**
 *   就 `document.createElement('video')` 了，没有被注入的入口。所以测试必须先在模块作用域
 *   装好全局，再 `await import('./player-core')` —— 见 player-core.test.ts 的 beforeAll。
 */

type Handler = () => void

/** 媒体元素：够 player-core 用的那几项 + 三个测试口（playImpl / emit / reset） */
export class MediaElementStub {
  src = ''
  currentTime = 0
  duration = 0
  volume = 1
  muted = false
  preload = ''
  playsInline = false
  /** 真实元素在 `play()` 成功前一直是 paused = true */
  paused = true
  error: { code: number } | null = null

  /**
   * `play()` 的实现。默认「成功」；测试把它换成：
   *   · `() => Promise.reject(new Error('boom'))` —— 模拟这个源放不出来；
   *   · `() => Promise.reject(new Error('AbortError: interrupted'))` —— 模拟被新加载打断；
   *   · 返回一个自己控制 resolve 的 promise —— 模拟「还在起播」的中间态。
   */
  playImpl: () => Promise<void> = () => {
    this.paused = false
    return Promise.resolve()
  }

  private readonly handlers = new Map<string, Set<Handler>>()

  play(): Promise<void> {
    return this.playImpl()
  }

  /** 只改 paused，不派发事件 —— 真实浏览器的事件是异步补的，测试里由用例自己 emit */
  pause(): void {
    this.paused = true
  }

  load(): void {
    /* 桩里什么都不用做：真实元素会重新解析 src */
  }

  removeAttribute(name: string): void {
    if (name === 'src') this.src = ''
  }

  addEventListener(type: string, handler: Handler): void {
    const set = this.handlers.get(type) ?? new Set<Handler>()
    set.add(handler)
    this.handlers.set(type, set)
  }

  removeEventListener(type: string, handler: Handler): void {
    this.handlers.get(type)?.delete(handler)
  }

  /** 测试用：派发一个媒体事件（playing / pause / error / ended / waiting …） */
  emit(type: string): void {
    for (const handler of [...(this.handlers.get(type) ?? [])]) handler()
  }

  /** 测试用：回到「什么都没放」，**不动**监听器（它们是 player-core 在模块加载时挂的） */
  reset(): void {
    this.src = ''
    this.currentTime = 0
    this.duration = 0
    this.volume = 1
    this.muted = false
    this.paused = true
    this.error = null
    this.playImpl = () => {
      this.paused = false
      return Promise.resolve()
    }
  }
}

export interface MediaStubs {
  media: MediaElementStub
  /** `window.songloft.tray.update` 的桩（断言「暂停时同步了托盘」用） */
  trayUpdate: (snapshot: unknown) => Promise<void>
}

/**
 * 把 `window` / `document` / `navigator` 换成够用的最小实现。
 *
 * ★ 必须在 import player-core **之前**调用（模块顶层就会建媒体元素）。
 * ★ 只实现被走到的那几项：多写的每一行都是将来要维护的假代码。
 * ★ `navigator` 刻意留空 —— player-core 用 `'mediaSession' in navigator` 判能力，
 *   空对象让它走「这个环境没有系统媒体控件」那条路（那些调用因此不参与本组用例）。
 */
export function installMediaStubs(trayUpdate: (snapshot: unknown) => Promise<void>): MediaStubs {
  const media = new MediaElementStub()
  const holder = { className: '', appendChild: () => undefined }
  const root = {
    dataset: {},
    style: { setProperty: () => undefined, removeProperty: () => undefined }
  }

  const target = globalThis as unknown as Record<string, unknown>
  /*
   * ★ 用 defineProperty 而不是直接赋值：`navigator` 在新版 Node 上是 **getter-only** 的
   *   只读属性（直接赋会抛 "Cannot set property navigator"），`document` 也难保将来不是。
   *   configurable 留着，让同一进程里后续的用例还能再装一遍。
   */
  const install = (key: string, value: unknown): void => {
    Object.defineProperty(target, key, { value, configurable: true, writable: true })
  }
  install('document', {
    body: { appendChild: () => undefined },
    documentElement: root,
    createElement: (tag: string) => (tag === 'video' ? media : holder)
  })
  install('navigator', {})
  install('window', {
    // 直接转给 node 的定时器：用例里用 vi.useFakeTimers() 接管，退避与超时都能按需推进
    setTimeout: (fn: () => void, ms?: number) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle: number) => globalThis.clearTimeout(handle),
    location: { hash: '' },
    songloft: { tray: { update: trayUpdate } }
  })

  return { media, trayUpdate }
}
