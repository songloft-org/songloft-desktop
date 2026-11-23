import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * 无限滚动分页：数据集整体已在内存（曲库 / 收藏 / 最近播放 / 歌单详情），
 * 「加载下一页」= 对全量数组做切片 + 模拟异步延迟，页面行为与真实接口一致
 * （滚近底部自动取下一页、可失败可重试），后续接真接口只需把 setTimeout 换成 fetch。
 */

export type InfiniteState = {
  /** 已加载数（受数据集长度收敛：数据被删时不会超过全量） */
  loaded: number
  total: number
  loading: boolean
  /** 全部加载完毕（空列表视为已完成，由 InfiniteFoot 决定空态不渲染页脚） */
  done: boolean
  /** 加载失败：页脚出现「点击重试」按钮，点 loadMore 重试 */
  error: boolean
  /** 滚动接近底部（IntersectionObserver 探测） */
  nearBottom: boolean
  /** 手动加载下一页：兜底按钮 / 失败重试共用 */
  loadMore: () => void
  /** 哨兵元素 ref：渲染在列表底部，IO 以它为探测目标 */
  sentinelRef: (el: HTMLElement | null) => void
}

export type Infinite<T> = InfiniteState & { items: T[] }

/**
 * `loadAll` 的收场：complete = 到底了；failed = 真失败（分页出错 / 一页零新增）；
 * cancelled = 这一代列表被顶掉了（resetKey 切换 / 刷新 / 卸载），不算错。
 */
export type LoadAllResult = 'complete' | 'failed' | 'cancelled'
export type LoadAll<T> = (onPage?: (added: T[]) => void) => Promise<LoadAllResult>

/** 从哨兵向上找最近的可滚动祖先（外滚页面 = .lib-outer；内滚列表 = .lt/.gs 根自身） */
function scrollParent(el: HTMLElement): HTMLElement | null {
  let p = el.parentElement
  while (p) {
    const oy = getComputedStyle(p).overflowY
    if (oy === 'auto' || oy === 'scroll') return p
    p = p.parentElement
  }
  return null
}

export function useInfinite<T>(
  all: T[],
  opts?: {
    /** 每页条数（默认 30） */
    pageSize?: number
    /** 模拟网络延迟 ms（默认 500） */
    delay?: number
    /** 数据集「身份」变化时重置回第一页（数据源 / 子标签切换）。排序等纯重排不要传 */
    resetKey?: string
    /** 每成功加载 N 次模拟失败 1 次（0 = 从不失败），用于验证失败兜底 UI */
    failEvery?: number
  }
): Infinite<T> {
  const pageSize = opts?.pageSize ?? 30
  const delay = opts?.delay ?? 500
  const failEvery = opts?.failEvery ?? 0

  const [count, setCount] = useState(() => Math.min(pageSize, all.length))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [nearBottom, setNearBottom] = useState(false)

  // 命令式镜像：IO 回调 / 定时器里读到的必须是最新值（all 每次渲染都是新数组）
  const allRef = useRef(all)
  allRef.current = all
  const countRef = useRef(count)
  const loadingRef = useRef(false)
  const failSeq = useRef(0)
  const timer = useRef<number | null>(null)
  const sentEl = useRef<HTMLElement | null>(null)
  const ioRef = useRef<IntersectionObserver | null>(null)

  const bump = useCallback((n: number) => {
    countRef.current = n
    setCount(n)
  }, [])

  const total = all.length
  const loaded = Math.min(count, total)
  const done = loaded >= total

  const loadMore = useCallback(() => {
    if (loadingRef.current) return // 重复加载防护
    const cur = Math.min(countRef.current, allRef.current.length)
    if (cur >= allRef.current.length) return // 已到底
    loadingRef.current = true
    setLoading(true)
    setError(false)
    timer.current = window.setTimeout(() => {
      timer.current = null
      loadingRef.current = false
      failSeq.current += 1
      if (failEvery && failSeq.current % failEvery === 0) {
        setLoading(false)
        setError(true) // 失败：交给页脚重试按钮
        return
      }
      bump(Math.min(countRef.current + pageSize, allRef.current.length))
      setLoading(false)
      chainCheckRef.current?.()
    }, delay)
  }, [bump, delay, failEvery, pageSize])

  // 追加一页后，若哨兵仍在触发区（页数据太少没填满视口），链式补载下一页
  const chainCheckRef = useRef<(() => void) | null>(null)
  chainCheckRef.current = () => {
    const el = sentEl.current
    if (!el) return
    const sp = scrollParent(el)
    const a = el.getBoundingClientRect()
    const near = sp
      ? a.top - sp.getBoundingClientRect().bottom < 240
      : a.top < window.innerHeight + 240
    if (near) loadMore()
  }

  // resetKey 变化（数据源 / 子标签切换）→ 重置回第一页
  const resetKey = opts?.resetKey ?? ''
  const firstKey = useRef(resetKey)
  useEffect(() => {
    if (firstKey.current === resetKey) return // 首次挂载不重置（useState 初值已就位）
    firstKey.current = resetKey
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    loadingRef.current = false
    failSeq.current = 0
    setError(false)
    setNearBottom(false)
    bump(Math.min(pageSize, allRef.current.length))
  }, [resetKey, bump, pageSize])

  // 哨兵挂载 → 建观察器：root 取运行时滚动祖先，rootMargin 提前 240px 触发
  const sentinelRef = useCallback(
    (el: HTMLElement | null) => {
      if (sentEl.current === el) return
      ioRef.current?.disconnect()
      ioRef.current = null
      sentEl.current = el
      if (!el || typeof IntersectionObserver === 'undefined') return // IO 不可用 → 只剩按钮兜底
      const root = scrollParent(el)
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            setNearBottom(e.isIntersecting)
            if (e.isIntersecting) loadMore() // 自动加载；done / loading 由 loadMore 自行拦截
          }
        },
        { root, rootMargin: '240px 0px' }
      )
      io.observe(el)
      ioRef.current = io
    },
    [loadMore]
  )

  // 卸载清理：挂起的定时器与观察器一并回收
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
      ioRef.current?.disconnect()
    },
    []
  )

  return {
    items: all.slice(0, loaded),
    loaded,
    total,
    loading,
    done,
    error,
    nearBottom,
    loadMore,
    sentinelRef
  }
}

const FOOT_CLS =
  'lt-foot border-line border-t col-span-full text-center text-ink-3 flex-none text-[9.5px] mt-1 pb-0 pt-1.5 px-1.5'
const FOOT_BTN =
  'if-btn [&.if-btn:hover]:text-accent bg-surface-2 border-0 cursor-pointer duration-[120ms] flex-none font-medium hover:bg-accent-soft px-2 py-[2px] rounded-[5px] text-[9.5px] text-ink-2 transition-all'

/**
 * 远端分页：数据在服务端，「加载下一页」= 真请求（offset 递增），接 API 的列表用这个。
 *
 * 与内存版（useInfinite）共用 InfiniteState 形状与哨兵/页脚，另给一个 `refresh`：
 * 保持已加载数量整表重取（扫描/元数据刷新结束、手动刷新按钮走它，页面不闪空）。
 *
 * ★ 竞态：每个请求带序号，回来时序号对不上就整包丢弃（resetKey 切换、refresh 都会作废
 *   在途请求）。itemsRef/totalRef 是**同步**镜像 —— 追加一页后链式补载读的是它，
 *   等异步 setState 落地再读就晚一拍，offset 会算重。
 * ★ resetKey 必须唯一标识这次查询（数据源/子标签/排序/排序方向/会话…）：它一变就清空
 *   重拉第一页。fetch 闭包每次渲染都是新的，只更新引用、**不**触发重取。
 */
export function useInfiniteRemote<T>(opts: {
  /** 每页条数（默认 30） */
  pageSize?: number
  /** 查询「身份」：变化即清空重拉第一页 */
  resetKey?: string
  /** 去重键（loadAll 续拉时判「这页是不是全是旧的」）；不传则按引用判等 */
  keyOf?: (item: T) => string | number
  /** 拉一页。offset 从 0 起；抛错交给页脚的重试按钮 */
  fetch: (offset: number, limit: number) => Promise<{ items: T[]; total: number }>
}): Infinite<T> & { refresh: () => void; loadAll: LoadAll<T> } {
  const pageSize = opts.pageSize ?? 30
  const resetKey = opts.resetKey ?? ''
  const fetchRef = useRef(opts.fetch)
  fetchRef.current = opts.fetch
  const keyOfRef = useRef(opts.keyOf)
  keyOfRef.current = opts.keyOf

  const [items, setItems] = useState<T[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [nearBottom, setNearBottom] = useState(false)

  const seq = useRef(0)
  // 同步镜像：回调 / 链式补载里读的必须是最新值（见上方竞态说明）
  const itemsRef = useRef<T[]>([])
  const totalRef = useRef(0)
  const loadingRef = useRef(false)
  const sentEl = useRef<HTMLElement | null>(null)
  const ioRef = useRef<IntersectionObserver | null>(null)

  const run = useCallback(
    (replace: boolean) => {
      if (loadingRef.current) {
        /*
         * 闸被占着时分两种情况：loadMore 该让（loadAll 在途时它本来就会把余下拉完）；
         * 但 **refresh 不能干等** —— 静默 no-op 会让扫描结束后的重拉凭空丢失（调用方
         * 以为刷新了）。bump 序号作废在途的那一轮（loadAll/run 在下个检查点退出，
         * 收尾因序号不符让给我们），由本次重取接管闸。
         */
        if (!replace) return
        seq.current += 1
      }
      const limit = replace ? Math.max(pageSize, itemsRef.current.length) : pageSize
      const token = ++seq.current
      loadingRef.current = true
      setLoading(true)
      setError(false)
      fetchRef
        .current(replace ? 0 : itemsRef.current.length, limit)
        .then((page) => {
          if (token !== seq.current) return
          const next = replace ? page.items : [...itemsRef.current, ...page.items]
          itemsRef.current = next
          totalRef.current = page.total
          setItems(next)
          setTotal(page.total)
        })
        .catch(() => {
          if (token !== seq.current) return
          setError(true)
        })
        .finally(() => {
          if (token !== seq.current) return
          loadingRef.current = false
          setLoading(false)
          // 页太少没填满视口时哨兵仍在触发区：链式补载下一页（此刻 loading 已解除）
          chainCheckRef.current?.()
        })
    },
    [pageSize]
  )

  const loadMore = useCallback(() => run(false), [run])
  /** 保持已加载数量整表重取（数据可能变少：以服务端返回为准截断） */
  const refresh = useCallback(() => run(true), [run])

  /**
   * 后台把**余下的分页一次拉完**，每拉到一页把新增的那些回调一次 —— 「播放全部」用它：
   * 起播只等已在手的那一页，余下的边拉边接进播放队列（调用方自己按 id 去重入队）。
   *
   * ★ 与 loadMore/refresh 共用 loadingRef 这把闸：一轮拉完期间滚动翻页不再另起请求
   *   （loadAll 本来就会把余下的都接上）。列表本身也跟着补全（页脚的「正在加载」是真的）。
   * ★ 零新增即 failed：后端排序平局打转 / 翻页期间数据被增删时，同一个 offset 再要
   *   也只会原地转 —— 静默返回 complete 会骗过调用方（队列此刻一定是残缺的）。
   * ★ 作废：resetKey 切换 / refresh / 卸载都会作废（检查序号）。作废后 loading 的收尾
   *   归触发作废的那一方，这里不碰。
   */
  const loadAll = useCallback<LoadAll<T>>(
    async (onPage) => {
      if (loadingRef.current) return 'cancelled'
      loadingRef.current = true
      setLoading(true)
      const seqAtStart = seq.current
      try {
        while (seq.current === seqAtStart && itemsRef.current.length < totalRef.current) {
          const page = await fetchRef.current(itemsRef.current.length, pageSize).catch(() => null)
          if (seq.current !== seqAtStart) return 'cancelled'
          if (!page) return 'failed'
          const keyOf = keyOfRef.current
          const keys = new Set<string | number>()
          const refs = new Set<T>()
          for (const it of itemsRef.current) {
            if (keyOf) keys.add(keyOf(it))
            else refs.add(it)
          }
          const fresh = page.items.filter((it) => (keyOf ? !keys.has(keyOf(it)) : !refs.has(it)))
          if (fresh.length === 0) return 'failed'
          itemsRef.current = [...itemsRef.current, ...fresh]
          totalRef.current = page.total
          setItems(itemsRef.current)
          setTotal(page.total)
          onPage?.(fresh)
        }
        return seq.current === seqAtStart && itemsRef.current.length >= totalRef.current
          ? 'complete'
          : 'cancelled'
      } finally {
        if (seq.current === seqAtStart) {
          loadingRef.current = false
          setLoading(false)
        }
      }
    },
    [pageSize]
  )

  // 追加一页后，若哨兵仍在触发区（页数据太少没填满视口），链式补载下一页
  const chainCheckRef = useRef<(() => void) | null>(null)
  chainCheckRef.current = () => {
    const el = sentEl.current
    if (!el || loadingRef.current) return
    if (itemsRef.current.length >= totalRef.current) return
    const sp = scrollParent(el)
    const a = el.getBoundingClientRect()
    const near = sp
      ? a.top - sp.getBoundingClientRect().bottom < 240
      : a.top < window.innerHeight + 240
    if (near) loadMore()
  }

  // 首挂拉第一页；resetKey 变化（查询身份变了）→ 作废在途请求、清空重拉
  const booted = useRef(false)
  useEffect(() => {
    if (!booted.current) {
      booted.current = true
      run(false)
      return
    }
    seq.current += 1 // 在途请求全部作废
    loadingRef.current = false
    itemsRef.current = []
    totalRef.current = 0
    setItems([])
    setTotal(0)
    setError(false)
    setNearBottom(false)
    run(false)
  }, [resetKey, run])

  // 哨兵挂载 → 建观察器：root 取运行时滚动祖先，rootMargin 提前 240px 触发
  const sentinelRef = useCallback(
    (el: HTMLElement | null) => {
      if (sentEl.current === el) return
      ioRef.current?.disconnect()
      ioRef.current = null
      sentEl.current = el
      if (!el || typeof IntersectionObserver === 'undefined') return // IO 不可用 → 只剩按钮兜底
      const root = scrollParent(el)
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            setNearBottom(e.isIntersecting)
            if (e.isIntersecting) loadMore()
          }
        },
        { root, rootMargin: '240px 0px' }
      )
      io.observe(el)
      ioRef.current = io
    },
    [loadMore]
  )

  // 卸载：作废在途请求 + 回收观察器
  useEffect(
    () => () => {
      seq.current += 1
      ioRef.current?.disconnect()
    },
    []
  )

  return {
    items,
    loaded: items.length,
    total,
    loading,
    done: items.length >= total,
    error,
    nearBottom,
    loadMore,
    sentinelRef,
    refresh,
    loadAll
  }
}

/** 列表底部状态条：加载中 / 到底 / 失败重试 / 兜底按钮；空列表不渲染（空态交给页面自己） */
export function InfiniteFoot({ inf, extra }: { inf: InfiniteState; extra?: string }) {
  const { loading, done, error, nearBottom, total, loadMore } = inf
  if (!total) return null
  return (
    <div className={FOOT_CLS} data-inf-foot>
      {loading ? (
        <span className="if-loading animate-pulse" aria-live="polite">
          正在加载更多 ...
        </span>
      ) : error ? (
        <button className={FOOT_BTN} onClick={loadMore}>
          加载失败，点击重试
        </button>
      ) : done ? (
        <span>
          已经到底了 · 共 {total} 首{extra ? ' · ' + extra : ''}
        </span>
      ) : nearBottom ? (
        <button className={FOOT_BTN} onClick={loadMore}>
          加载更多
        </button>
      ) : null}
      {!done ? <div ref={inf.sentinelRef} className="h-px" data-inf-sentinel></div> : null}
    </div>
  )
}
