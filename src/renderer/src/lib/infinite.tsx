import { useCallback, useEffect, useRef, useState } from 'react'

import {
  CursorPageSequence,
  PageSequence,
  type RemotePageClaim,
  prefetchReached,
  prefetchRootMargin
} from './list-prefetch'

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

/**
 * 滚动条拖拽冻结守卫。
 *
 * ★ 问题：拖动**原生滚动条**时若列表追加一页（30 行 ≈ 840px 内容高度骤增），滚动条 thumb
 *   瞬间缩短跳动，指针与 thumb 的相对位置突变 —— 体感就是鼠标「脱离」滚动条、列表猛跳。
 *   无限滚动的 IO 哨兵恰好在拖到接近底部时触发追加，正中靶心。
 * ★ 策略：指针按在滚动条带上（clientX 落在容器右缘的滚动条宽度内）即进入拖拽态；
 *   期间分页层冻结一切插入（只记 pending），`pointerup` 后经 onDragEnd 一次性落位。
 *
 * 用法：`bind(scrollEl)` 挂到滚动容器（哨兵 ref 拿到 scrollParent 后调）；
 * `dragging` ref 供分页层在「要插入数据」的每个时机自查；`onDragEnd` 做落位。
 */
function useScrollbarDragFreeze(
  dragging: React.MutableRefObject<boolean>,
  onDragEnd: () => void
): (el: HTMLElement | null) => void {
  const endRef = useRef(onDragEnd)
  endRef.current = onDragEnd
  const spRef = useRef<HTMLElement | null>(null)

  const down = useCallback(
    (e: PointerEvent) => {
      const el = spRef.current
      if (!el || dragging.current) return
      const sb = el.offsetWidth - el.clientWidth // 纵向滚动条宽度（无滚动条时为 0）
      if (sb <= 0) return
      const rect = el.getBoundingClientRect()
      if (e.clientX < rect.right - sb - 1) return // 不在滚动条带上：普通内容点击，不管
      dragging.current = true
    },
    [dragging]
  )

  const up = useCallback(() => {
    if (!dragging.current) return
    dragging.current = false
    endRef.current()
  }, [dragging])

  const bind = useCallback(
    (el: HTMLElement | null) => {
      if (spRef.current) {
        spRef.current.removeEventListener('pointerdown', down)
        window.removeEventListener('pointerup', up)
        spRef.current = null
      }
      if (el) {
        el.addEventListener('pointerdown', down)
        window.addEventListener('pointerup', up)
        spRef.current = el
      }
    },
    [down, up]
  )

  return bind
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
  // 滚动条拖拽冻结（见 useScrollbarDragFreeze）：拖拽期间不插入，pending 记账、松手落位
  const scrollbarDrag = useRef(false)
  const dragPendingCount = useRef<number | null>(null)
  const dragPendingMore = useRef(false)

  const bump = useCallback((n: number) => {
    countRef.current = n
    setCount(n)
  }, [])

  const total = all.length
  const loaded = Math.min(count, total)
  const done = loaded >= total

  const loadMore = useCallback(() => {
    if (scrollbarDrag.current) {
      dragPendingMore.current = true // 拖滚动条中：松手后再加载（onDragEnd 落位）
      return
    }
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
      if (scrollbarDrag.current) {
        // 模拟延迟恰好在拖拽中到点：冻结插入，目标数量记账、松手一次性落位
        dragPendingCount.current = Math.min(countRef.current + pageSize, allRef.current.length)
        setLoading(false)
        return
      }
      bump(Math.min(countRef.current + pageSize, allRef.current.length))
      setLoading(false)
      chainCheckRef.current?.()
    }, delay)
  }, [bump, delay, failEvery, pageSize])

  // 松手落位：冻结期间攒下的「待插入数量 / 待加载标记」在这里兑现
  const bindDragGuard = useScrollbarDragFreeze(scrollbarDrag, () => {
    if (dragPendingCount.current !== null) {
      const target = dragPendingCount.current
      dragPendingCount.current = null
      bump(target)
      chainCheckRef.current?.()
    } else if (dragPendingMore.current) {
      dragPendingMore.current = false
      loadMore()
    }
  })

  // 追加一页后，若哨兵仍在预取区（页数据太少没填满视口），链式补载下一页
  const chainCheckRef = useRef<(() => void) | null>(null)
  chainCheckRef.current = () => {
    const el = sentEl.current
    if (!el) return
    const sp = scrollParent(el)
    const near = prefetchReached({
      sentinelTop: el.getBoundingClientRect().top,
      containerBottom: sp ? sp.getBoundingClientRect().bottom : null,
      viewportHeight: window.innerHeight
    })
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

  // 数据集异步到位 / 增长时收敛 count 基线：挂载那一刻 all 往往还是空数组（真数据在
  // 请求回来后才有），count 就从 0 起步，之后只能靠「一页 +500ms」的链式补载往上爬，
  // 用户拉到底看到的行数迟迟追不上页头计数。数据到位后先把基线补到至少一页；
  // 链式补载进行中（loading）不插手，交给既有的链收尾。
  useEffect(() => {
    const base = Math.min(pageSize, allRef.current.length)
    if (base > countRef.current && !loadingRef.current) bump(base)
  }, [total, bump, pageSize])

  // 哨兵挂载 → 建观察器：root 取运行时滚动祖先，预取距离见 list-prefetch
  const sentinelRef = useCallback(
    (el: HTMLElement | null) => {
      if (sentEl.current === el) return
      ioRef.current?.disconnect()
      ioRef.current = null
      sentEl.current = el
      if (!el || typeof IntersectionObserver === 'undefined') {
        bindDragGuard(null) // IO 不可用 → 只剩按钮兜底；守卫也一并撤
        return
      }
      const root = scrollParent(el)
      bindDragGuard(root)
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            setNearBottom(e.isIntersecting)
            if (e.isIntersecting) loadMore() // 自动加载；done / loading 由 loadMore 自行拦截
          }
        },
        { root, rootMargin: prefetchRootMargin() }
      )
      io.observe(el)
      ioRef.current = io
    },
    [loadMore, bindDragGuard]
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
  'lt-foot border-line border-t col-span-full text-center text-ink-3 flex-none text-micro mt-1 pb-0 pt-1.5 px-1.5'
const FOOT_BTN =
  'if-btn [&.if-btn:hover]:text-accent bg-surface-2 border-0 cursor-pointer duration-150 flex-none font-medium hover:bg-accent-soft px-2 py-[2px] rounded-ctl text-micro text-ink-2 transition-all'

/** 远端一页的请求参数：游标模式只带 after，偏移模式只带 offset，两者后端禁止同传 */
export interface RemotePageRequest {
  limit: number
  offset: number | null
  /** 第一页为 ''（游标起点），后续为上一页的 next_cursor；偏移模式为 null */
  after: string | null
  includeTotal: boolean
  replace: boolean
}

/** 远端一页的响应：游标模式由 has_more / next_cursor 驱动翻页与到底 */
export interface RemotePage<T> {
  items: T[]
  total?: number
  hasMore?: boolean
  nextCursor?: string
}

/**
 * 远端分页：数据在服务端，「加载下一页」= 真请求，接 API 的列表用这个。
 *
 * 两种取页口径由 `cursorMode` 切换：
 *   · 偏移模式：offset 递增，默认返回精确 total；
 *   · 游标模式（后端 v2.13.16 起的 `/songs`）：按 `added_at` + 歌曲 ID 定位，首屏发
 *     `after=` + `include_total=true` 一次拿到总数与 `next_cursor`，后续只带 `after=next_cursor`，
 *     以 `has_more` 判到底 —— 插入/删除歌曲时不会错页或漏行。
 *
 * 与内存版（useInfinite）共用 InfiniteState 形状与哨兵/页脚，另给一个 `refresh`：
 * 保持已加载数量整表重取（扫描/元数据刷新结束、手动刷新按钮走它，页面不闪空）。
 *
 * ★ 竞态：每个请求带序号，回来时序号对不上就整包丢弃（resetKey 切换、refresh 都会作废
 *   在途请求）。itemsRef/totalRef/hasMoreRef 是**同步**镜像 —— 追加一页后链式补载读的是它，
 *   等异步 setState 落地再读就晚一拍，游标或 offset 会算重。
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
  /** 游标分页模式（按 added_at + ID 定位）；切换时务必同时换 resetKey */
  cursorMode?: boolean
  /** 拉一页；抛错交给页脚的重试按钮 */
  fetch: (page: RemotePageRequest) => Promise<RemotePage<T>>
}): Infinite<T> & { refresh: () => void; loadAll: LoadAll<T> } {
  const pageSize = opts.pageSize ?? 30
  const resetKey = opts.resetKey ?? ''
  const fetchRef = useRef(opts.fetch)
  fetchRef.current = opts.fetch
  const keyOfRef = useRef(opts.keyOf)
  keyOfRef.current = opts.keyOf
  const cursorModeRef = useRef(opts.cursorMode ?? false)
  cursorModeRef.current = opts.cursorMode ?? false

  const [items, setItems] = useState<T[]>([])
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [nearBottom, setNearBottom] = useState(false)

  const seq = useRef(0)
  // 取页序号：offset / 游标与「这一轮还算不算数」由同一处认领（见 list-prefetch）
  const offsetPages = useRef(new PageSequence())
  const cursorPages = useRef(new CursorPageSequence())
  const activePages = () => (cursorModeRef.current ? cursorPages.current : offsetPages.current)
  // 同步镜像：回调 / 链式补载里读的必须是最新值（见上方竞态说明）
  const itemsRef = useRef<T[]>([])
  const totalRef = useRef(0)
  const hasMoreRef = useRef(true)
  const loadingRef = useRef(false)
  const sentEl = useRef<HTMLElement | null>(null)
  const ioRef = useRef<IntersectionObserver | null>(null)
  // 滚动条拖拽冻结（见 useScrollbarDragFreeze）：拖拽期间请求结果先记账不落位，松手再合并
  const scrollbarDrag = useRef(false)
  const dragPendingPage = useRef<{
    page: RemotePage<T>
    claim: RemotePageClaim
    replace: boolean
    token: number
  } | null>(null)
  const dragPendingMore = useRef(false)
  // loadAll 排队等闸的唤醒表：闸一释放（或身份作废）就兑现，卸载时也不能留下挂起的等待者
  const idleWaiters = useRef<Set<() => void>>(new Set())

  const wakeIdleWaiters = useCallback(() => {
    const waiters = [...idleWaiters.current]
    idleWaiters.current = new Set()
    for (const wake of waiters) wake()
  }, [])

  /** 释放分页闸并唤醒等闸者；syncLoading=false 用于 reset / 卸载（新的一轮自己管 UI） */
  const releaseGate = useCallback(
    (syncLoading = true) => {
      loadingRef.current = false
      if (syncLoading) setLoading(false)
      wakeIdleWaiters()
    },
    [wakeIdleWaiters]
  )

  /** 作废当前代次并唤醒等闸者：refresh / resetKey / 卸载都让在途 loadAll 立即返回 cancelled */
  const invalidate = useCallback(() => {
    seq.current = offsetPages.current.invalidate()
    cursorPages.current.invalidate()
    wakeIdleWaiters()
  }, [wakeIdleWaiters])

  /** 闸被占时排队等它落位，而不是把「此刻有人在加载」误判成列表身份变更 */
  const waitForIdle = useCallback(
    () =>
      new Promise<void>((resolve) => {
        if (!loadingRef.current) {
          resolve()
          return
        }
        idleWaiters.current.add(resolve)
      }),
    []
  )

  /** 落位一页：更新同步镜像与界面状态，游标模式下同步接力 next_cursor / has_more */
  const commitPage = useCallback(
    (page: RemotePage<T>, claim: RemotePageClaim, replace: boolean) => {
      const next = replace ? page.items : [...itemsRef.current, ...page.items]
      itemsRef.current = next
      totalRef.current = page.total ?? totalRef.current
      setItems(next)
      setTotal(totalRef.current)
      if (cursorModeRef.current) cursorPages.current.observe(claim.token, page)
      hasMoreRef.current = cursorModeRef.current
        ? !cursorPages.current.isDone()
        : next.length < totalRef.current
      setHasMore(hasMoreRef.current)
    },
    []
  )

  const run = useCallback(
    (replace: boolean) => {
      if (scrollbarDrag.current) {
        // 拖滚动条中：此刻插入一页会让 thumb 跳动（指针体感「脱离」）—— 记账、松手再拉
        dragPendingMore.current = true
        return
      }
      if (loadingRef.current) {
        /*
         * 闸被占着时分两种情况：loadMore 该让（loadAll 在途时它本来就会把余下拉完）；
         * 但 **refresh 不能干等** —— 静默 no-op 会让扫描结束后的重拉凭空丢失（调用方
         * 以为刷新了）。bump 序号作废在途的那一轮（loadAll/run 在下个检查点退出，
         * 收尾因序号不符让给我们），由本次重取接管闸。
         */
        if (!replace) return
        invalidate()
      }
      // 请求参数与代次由同一处认领：已有在途时 beginRemote 返回 null（不重复发同一页）
      const claim = activePages().beginRemote({
        loaded: itemsRef.current.length,
        pageSize,
        replace
      })
      if (!claim) return
      seq.current = claim.token
      loadingRef.current = true
      setLoading(true)
      setError(false)
      fetchRef
        .current({
          limit: claim.limit,
          offset: claim.offset,
          after: claim.after,
          includeTotal: claim.includeTotal,
          replace
        })
        .then((page) => {
          if (!activePages().isCurrent(claim.token)) return
          if (scrollbarDrag.current) {
            // 请求恰好在拖拽中回来：结果先记账、闸保持占用，松手后落位（onDragEnd）
            dragPendingPage.current = { page, claim, replace, token: claim.token }
            return
          }
          commitPage(page, claim, replace)
        })
        .catch(() => {
          if (!activePages().isCurrent(claim.token)) return
          setError(true)
        })
        .finally(() => {
          if (!activePages().isCurrent(claim.token)) return
          // 冻结中：闸保持占用（IO 再触发 run 会被入口拦成 pendingMore），松手由 onDragEnd 收尾
          if (dragPendingPage.current?.token === claim.token) return
          activePages().settle(claim.token)
          releaseGate()
          // 页太少没填满视口时哨兵仍在预取区：链式补载下一页（此刻 loading 已解除）
          chainCheckRef.current?.()
        })
    },
    [pageSize, invalidate, releaseGate, commitPage]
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
   * ★ 闸被占不算作废：首屏 / 滚动分页 / 拖拽冻结期间调用会排队等它落位，再接着续拉 ——
   *   否则「播放全部」恰好点在一页在途时，队列就永远停在已加载的那几页。
   * ★ 作废：resetKey 切换 / refresh / 卸载都会作废并唤醒等待者（返回 cancelled）。
   *   作废后 loading 的收尾归触发作废的那一方，这里不碰。
   */
  const loadAll = useCallback<LoadAll<T>>(
    async (onPage) => {
      const seqAtStart = seq.current
      while (loadingRef.current) {
        if (seq.current !== seqAtStart) return 'cancelled'
        await waitForIdle()
      }
      if (seq.current !== seqAtStart) return 'cancelled'
      loadingRef.current = true
      setLoading(true)
      try {
        while (seq.current === seqAtStart && hasMoreRef.current) {
          const request: RemotePageRequest = cursorModeRef.current
            ? {
                limit: pageSize,
                offset: null,
                after: cursorPages.current.nextCursor,
                includeTotal: false,
                replace: false
              }
            : {
                limit: pageSize,
                offset: itemsRef.current.length,
                after: null,
                includeTotal: true,
                replace: false
              }
          if (cursorModeRef.current && request.after === null) {
            hasMoreRef.current = false
            setHasMore(false)
            break
          }
          const page = await fetchRef.current(request).catch(() => null)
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
          totalRef.current = page.total ?? totalRef.current
          setItems(itemsRef.current)
          setTotal(totalRef.current)
          if (cursorModeRef.current) cursorPages.current.observe(seqAtStart, page)
          hasMoreRef.current = cursorModeRef.current
            ? !cursorPages.current.isDone()
            : itemsRef.current.length < totalRef.current
          setHasMore(hasMoreRef.current)
          onPage?.(fresh)
        }
        return seq.current === seqAtStart && !hasMoreRef.current ? 'complete' : 'cancelled'
      } finally {
        if (seq.current === seqAtStart) releaseGate()
      }
    },
    [pageSize, waitForIdle, releaseGate]
  )

  // 追加一页后，若哨兵仍在预取区（页数据太少没填满视口），链式补载下一页
  const chainCheckRef = useRef<(() => void) | null>(null)
  chainCheckRef.current = () => {
    const el = sentEl.current
    if (!el || loadingRef.current) return
    if (!hasMoreRef.current) return
    const sp = scrollParent(el)
    const near = prefetchReached({
      sentinelTop: el.getBoundingClientRect().top,
      containerBottom: sp ? sp.getBoundingClientRect().bottom : null,
      viewportHeight: window.innerHeight
    })
    if (near) loadMore()
  }

  // 松手落位：冻结期间攒下的「待合并页 / 待加载标记」在这里兑现
  const bindDragGuard = useScrollbarDragFreeze(scrollbarDrag, () => {
    const page = dragPendingPage.current
    dragPendingPage.current = null
    if (page && page.token === seq.current) {
      commitPage(page.page, page.claim, page.replace)
      activePages().settle(page.token) // 冻结期间闸一直占着：落位这一下才真正放开
      releaseGate()
      chainCheckRef.current?.()
    } else if (dragPendingMore.current) {
      dragPendingMore.current = false
      loadMore()
    }
  })

  // 首挂拉第一页；resetKey 变化（查询身份变了）→ 作废在途请求、清空重拉
  const booted = useRef(false)
  useEffect(() => {
    if (!booted.current) {
      booted.current = true
      run(false)
      return
    }
    invalidate() // 在途请求与等闸者全部作废
    releaseGate(false)
    itemsRef.current = []
    totalRef.current = 0
    hasMoreRef.current = true
    setItems([])
    setTotal(0)
    setHasMore(true)
    setError(false)
    setNearBottom(false)
    run(false)
  }, [resetKey, run, invalidate, releaseGate])

  // 哨兵挂载 → 建观察器：root 取运行时滚动祖先，预取距离见 list-prefetch（比原 240 更早）
  const sentinelRef = useCallback(
    (el: HTMLElement | null) => {
      if (sentEl.current === el) return
      ioRef.current?.disconnect()
      ioRef.current = null
      sentEl.current = el
      if (!el || typeof IntersectionObserver === 'undefined') {
        bindDragGuard(null) // IO 不可用 → 只剩按钮兜底；守卫也一并撤
        return
      }
      const root = scrollParent(el)
      bindDragGuard(root)
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            setNearBottom(e.isIntersecting)
            if (e.isIntersecting) loadMore()
          }
        },
        { root, rootMargin: prefetchRootMargin() }
      )
      io.observe(el)
      ioRef.current = io
    },
    [loadMore, bindDragGuard]
  )

  // 卸载：作废在途请求 + 回收观察器
  useEffect(
    () => () => {
      invalidate()
      releaseGate(false)
      ioRef.current?.disconnect()
    },
    [invalidate, releaseGate]
  )

  return {
    items,
    loaded: items.length,
    total,
    loading,
    done: !hasMore,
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
