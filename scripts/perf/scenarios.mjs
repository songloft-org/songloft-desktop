/**
 * 性能基线的**场景脚本**（页面内表达式，交给 CDP 的 `Runtime.evaluate` 执行）。
 *
 * 三条口径，改之前先读：
 *
 * 1. **只读界面，不改产品代码**。所有度量都靠 DOM 查询 + `performance` API +
 *    `window.songloft` 已有桥接，仪表不侵入业务。
 * 2. **可见性判据与 e2e 同一个**：页面槽与两个内容面都常驻 DOM，只排除
 *    `[data-hidden="true"]` / `[inert]` 子树。★ 与 e2e 不同的是这里**还要再筛一层
 *    `clientHeight > 0`** —— 曲库的列表 / 文件夹 / 缩略图三套视图同时挂在 DOM 里，
 *    靠 `display` 藏起来的那几个不会被 `vis()` 排除，按顺序取第一个会量到「看不见的列表」。
 * 3. **数字要能跨批次比**。列表加载进度只认 `.vh-sub` 里的「全部 N 首 / 已加载 M」，
 *    不认 `.lt-row` 的 DOM 条数 —— 行窗口化落地后 DOM 条数会变，而这两个数字不会。
 */

/** 滚动采样的帧数（每帧滚 160px；60Hz 下约 2 秒） */
export const SCROLL_FRAMES = 120

/** 播放态采样时长（毫秒） */
export const PLAYBACK_MS = 10000

/** 设置写盘的往返采样次数（每次都会触发一次主进程落盘） */
export const SETTINGS_PATCH_ROUNDS = 20

/** 列表加载到位的轮询上限（每轮滚到底 + 等 220ms） */
export const LOAD_MAX_ROUNDS = 90

/**
 * 页面侧助手：只做一件关键的事 —— **找那个真正在屏幕上、且真的能滚的列表**。
 *
 * 曲库页同时挂着列表视图（`.lt`）、文件夹视图与缩略图网格，切换靠 `display`；
 * e2e 的 `vis()` 只认 `data-hidden` / `inert`，所以这里再按 `clientHeight > 0` 过滤。
 */
export const PERF_HELPERS = String.raw`window.__perf = (() => {
  const visible = (sel) =>
    Array.from(document.querySelectorAll(sel)).filter(
      (el) => !el.closest('[data-hidden="true"]') && !el.closest('[inert]')
    )
  return {
    visible: visible,
    list() {
      const lists = visible('.lt')
      return lists.find((el) => el.clientHeight > 0) || lists[0] || null
    },
    rows() {
      const list = this.list()
      return list ? list.querySelectorAll('.lt-row').length : 0
    },
    /**
     * 真正在滚的那个容器。
     *
     * ★ 不能写死 .lt：.lib-body 是 grow + shrink-0，列表会被内容撑高，
     *   实际滚动发生在 .shell-body（base.css 的 overflow-y: auto）。
     *   顺序：列表自己能滚 → 最近的 overflow auto/scroll 且内容更高的祖先 → 文档。
     */
    scroller() {
      const list = this.list()
      if (!list) return null
      if (list.scrollHeight > list.clientHeight + 1) return list
      let el = list.parentElement
      while (el) {
        const overflowY = getComputedStyle(el).overflowY
        if (/(auto|scroll)/.test(overflowY) && el.scrollHeight > el.clientHeight + 1) return el
        el = el.parentElement
      }
      const doc = document.scrollingElement
      return doc && doc.scrollHeight > doc.clientHeight + 1 ? doc : null
    }
  }
})()`

/** 新建文档时注入：记录「首屏可交互」的时刻（相对 navigationStart） */
export const BOOT_PROBE = String.raw`window.__perfBoot = { readyAt: 0, startedAt: performance.now() }
;(function tick() {
  if (document.querySelector('.nav-item, #login-user')) {
    window.__perfBoot.readyAt = performance.now()
    return
  }
  requestAnimationFrame(tick)
})()`

/**
 * reload 之后读启动指标。
 *
 * ★ 必须等**新文档**的 `__perfBoot` 出现再读：旧文档没有这个对象，`waitFor` 若只等
 *   `.nav-item` 会在 reload 尚未生效时立刻命中旧文档，读回来全是 0（第一版就是这么错的）。
 */
export const BOOT_READY_EXPR = 'Boolean(window.__perfBoot && window.__perfBoot.readyAt > 0)'

export const READ_BOOT = String.raw`(() => {
  const nav = performance.getEntriesByType('navigation')[0] || {}
  const fcp = performance.getEntriesByName('first-contentful-paint')[0] || {}
  const boot = window.__perfBoot || {}
  return {
    readyAt: boot.readyAt || 0,
    fcp: fcp.startTime || 0,
    responseEnd: nav.responseEnd || 0,
    domContentLoaded: nav.domContentLoadedEventEnd || 0,
    loadEvent: nav.loadEventEnd || 0
  }
})()`

/** 列表现状：加载进度（文案口径）+ DOM 行数 + 滚动容器尺寸 */
export const LIST_INFO = String.raw`(() => {
  const scroller = window.__perf.scroller()
  const sub = (window.__perf.visible('.vh-sub')[0] || {}).textContent || ''
  const total = /全部 (\d+) 首/.exec(sub)
  const loaded = /已加载 (\d+)/.exec(sub)
  return {
    rows: window.__perf.rows(),
    total: total ? Number(total[1]) : 0,
    loaded: loaded ? Number(loaded[1]) : 0,
    scrollTop: scroller ? scroller.scrollTop : 0,
    scrollHeight: scroller ? scroller.scrollHeight : 0,
    clientHeight: scroller ? scroller.clientHeight : 0,
    subtitle: sub
  }
})()`

/** 滚到列表底部，触发无限滚动的哨兵 */
export const LOAD_MORE = String.raw`(() => {
  const target = window.__perf.scroller()
  if (!target) return 'NO_SCROLLER'
  target.scrollTop = target.scrollHeight
  return 'OK'
})()`

/** 切到曲库页 */
export const OPEN_LIBRARY = String.raw`(() => {
  const el = document.querySelector('.nav-item[data-pane="library"]')
  if (!el) return 'NOT_FOUND:.nav-item[data-pane="library"]'
  el.click()
  return 'OK'
})()`

/** 双击可见列表的第一行起播（与 e2e 的 dbl 同口径：从元素派发 dblclick） */
export const PLAY_FIRST = String.raw`(() => {
  const row = window.__perf.visible('.lt-row')[0]
  if (!row) return 'NOT_FOUND:.lt-row'
  row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }))
  return 'OK'
})()`

/** 正在播放（播放键显示的是暂停图标） */
export const PLAYING_EXPR =
  'Boolean(document.querySelector(\'.playbar .play-main use[href="#i-pause"]\'))'

/** 进大屏：点播放条上的封面（与用户点封面的入口同一个） */
export const OPEN_BIG = String.raw`(() => {
  const el = document.querySelector('.playbar .thumb')
  if (!el) return 'NOT_FOUND:.playbar .thumb'
  el.click()
  return 'OK'
})()`

/** 大屏已挂出来 */
export const BIG_OPEN_EXPR = "Boolean(document.querySelector('.bigscreen'))"

/** 关大屏：Esc（与组件自己的快捷键同口径，见 BigScreen 的 keydown） */
export const CLOSE_BIG = String.raw`(() => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  return 'OK'
})()`

/** 滚动采样：每帧滚 160px，记录相邻两帧的间隔 */
export const SCROLL_SAMPLE = String.raw`(() =>
  new Promise((resolve) => {
    const target = window.__perf.scroller()
    if (!target) {
      resolve({ error: 'no-scroller', frames: [] })
      return
    }
    const frames = []
    let last = performance.now()
    let i = 0
    const tick = () => {
      const now = performance.now()
      frames.push(now - last)
      last = now
      target.scrollTop = Math.min(target.scrollHeight, target.scrollTop + 160)
      i += 1
      if (i < __SCROLL_FRAMES__) requestAnimationFrame(tick)
      else
        resolve({
          frames: frames,
          scrolledTo: target.scrollTop,
          scrollHeight: target.scrollHeight,
          domRows: window.__perf.rows()
        })
    }
    requestAnimationFrame(tick)
  }))()`

/** 播放态采样：10 秒内逐帧间隔 + longtask 时长 */
export const PLAYBACK_SAMPLE = String.raw`(() =>
  new Promise((resolve) => {
    const longTasks = []
    let observer = null
    try {
      observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) longTasks.push(entry.duration)
      })
      observer.observe({ entryTypes: ['longtask'] })
    } catch {
      observer = null
    }
    const frames = []
    let last = performance.now()
    const startedAt = last
    const tick = () => {
      const now = performance.now()
      frames.push(now - last)
      last = now
      if (now - startedAt < __PLAYBACK_MS__) requestAnimationFrame(tick)
      else {
        if (observer) observer.disconnect()
        resolve({ frames: frames, longTasks: longTasks })
      }
    }
    requestAnimationFrame(tick)
  }))()`

/** 设置写盘往返：连续 patch，逐次计时（同步落盘会直接顶在这条时间上） */
export const SETTINGS_PATCH = String.raw`(async () => {
  const times = []
  for (let i = 0; i < __PATCH_ROUNDS__; i += 1) {
    const startedAt = performance.now()
    await window.songloft.settings.patch({ volume: 40 + (i % 5) })
    times.push(performance.now() - startedAt)
  }
  return times
})()`

/**
 * 把占位符换成调用方给的数字。
 *
 * 页面脚本用 `String.raw` 写（`\d` 这类转义要原样交给浏览器），所以帧数 / 时长不能靠
 * 模板插值。占位符集中在这里替换，`measure.mjs` 只管传值。
 */
export function withTuning(script) {
  return script
    .replaceAll('__SCROLL_FRAMES__', String(SCROLL_FRAMES))
    .replaceAll('__PLAYBACK_MS__', String(PLAYBACK_MS))
    .replaceAll('__PATCH_ROUNDS__', String(SETTINGS_PATCH_ROUNDS))
}
