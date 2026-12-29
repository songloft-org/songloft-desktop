/**
 * 列表分页的**预取距离**与**取页计划**（纯函数，可单测）。
 *
 * ★ 为什么要把 240 抬大：哨兵在「距底 240px」才触发，而一页 30 行 ≈ 840px 内容、一次请求
 *   在真机上要 200–450ms —— 用户滚到底时那页往往还在路上，看到的就是停住等。预取距离必须
 *   大于「一页的高度」再加上「一次请求的时间 × 滚动速度」，才谈得上到底前就位。
 * ★ 为什么单独成模块：这个数字以前在 `infinite.tsx` 里出现四次（两个 hook 的 IO 与链式
 *   补载各一份），改一处漏三处；几何判断（外滚页面 vs 内滚容器）也各写一遍，容易漂。
 * ★ 取页计划与「过期响应」判定也在这里：offset 由已加载数量算出、游标由响应里的 next_cursor
 *   接力、代次由调用方递增 —— 同一时刻只允许一页在途的闸仍在 hook 里，这里只保证算出来的
 *   请求参数不重复。
 */

/** 预取距离（px）：比原 240 明显提前，约等于一页列表高度 + 半屏余量 */
export const LIST_PREFETCH_MARGIN = 640

/** IO 的 rootMargin 字符串（上/下都留同样的余量，横向不加） */
export function prefetchRootMargin(margin: number = LIST_PREFETCH_MARGIN): string {
  return `${margin}px 0px`
}

/**
 * 哨兵是否已进入预取区。
 *
 * `containerBottom` = 内滚容器（`.lt`/`.gs` 根）的可视底边；外滚页面时为 null，
 * 以 `viewportHeight` 为底边。两种情况都是「哨兵顶边 - 底边 < margin」。
 */
export function prefetchReached(input: {
  sentinelTop: number
  containerBottom: number | null
  viewportHeight: number
  margin?: number
}): boolean {
  const margin = input.margin ?? LIST_PREFETCH_MARGIN
  const bottom = input.containerBottom ?? input.viewportHeight
  return input.sentinelTop - bottom < margin
}

/** 一页请求的 offset / limit：刷新时整表重取（offset 归零、limit 覆盖已加载数） */
export function planPageRequest(input: { loaded: number; pageSize: number; replace: boolean }): {
  offset: number
  limit: number
} {
  const { loaded, pageSize, replace } = input
  if (replace) return { offset: 0, limit: Math.max(pageSize, loaded) }
  return { offset: Math.max(0, loaded), limit: pageSize }
}

/** 响应回来时这一代是否仍然有效（reset / refresh / 卸载都会推进代次） */
export function isStaleToken(token: number, current: number): boolean {
  return token !== current
}

/** 合并一页：追加或整表替换；refresh 以服务端返回为准（数据可能变少） */
export function mergePage<T>(
  prev: readonly T[],
  page: { items: T[]; total: number },
  replace: boolean
): { items: T[]; total: number } {
  return { items: replace ? page.items : [...prev, ...page.items], total: page.total }
}

/**
 * 一次列表的**取页序号**：谁在途、算出的 offset 是多少、回来时还算不算数。
 *
 * ★ 为什么不让调用方各自 `token = ++seq`：offset 由「已加载数量」算出，而加载数量是异步
 *   落地的 —— 两处都自己算就会在同一批数据上算出同一个 offset（重复请求），或者在与
 *   刷新交织时算出重叠区间（错页）。序号与 offset 由同一处认领，才能保证「一次只有一个
 *   offset 在途、连续页首尾相接」。
 * ★ replace（刷新/整表重取）不受闸限制：它本来就该顶掉在途那一轮，并以新代次接管。
 */
export class PageSequence {
  private seq = 0
  private claim: { token: number; offset: number } | null = null

  /** 当前代次：调用方保存它，事后比对即可判断「这轮是否已被作废」 */
  get token(): number {
    return this.seq
  }

  /** 在途那一页的 offset（null = 没有在途） */
  get pendingOffset(): number | null {
    return this.claim?.offset ?? null
  }

  isCurrent(token: number): boolean {
    return !isStaleToken(token, this.seq)
  }

  /**
   * 认领下一页；已有在途且不是整表重取时返回 null（调用方据此让路）。
   * 返回的 offset/limit 就是这一次请求该发的参数。
   */
  begin(input: {
    loaded: number
    pageSize: number
    replace: boolean
  }): { token: number; offset: number; limit: number } | null {
    if (this.claim && !input.replace) return null
    const plan = planPageRequest(input)
    this.seq += 1
    this.claim = { token: this.seq, offset: plan.offset }
    return { token: this.seq, ...plan }
  }

  /** 统一取页声明：偏移模式不带 after，默认统计总数 */
  beginRemote(input: {
    loaded: number
    pageSize: number
    replace: boolean
  }): RemotePageClaim | null {
    const claim = this.begin(input)
    if (!claim) return null
    return {
      token: claim.token,
      offset: claim.offset,
      limit: claim.limit,
      after: null,
      includeTotal: true
    }
  }

  /** 这一页已经落位 / 失败，释放闸（代次不变：它仍是当前那一代） */
  settle(token: number): void {
    if (this.claim?.token === token) this.claim = null
  }

  /** 作废：reset / refresh / 卸载 —— 在途响应与等闸者都不再算数。返回新的代次号 */
  invalidate(): number {
    this.seq += 1
    this.claim = null
    return this.seq
  }
}

/** 远端一页的请求参数（偏移模式与游标模式共用） */
export interface RemotePageClaim {
  token: number
  limit: number
  /** 偏移分页的起点；游标模式恒为 null（后端禁止 after 与 offset 同传） */
  offset: number | null
  /** 游标分页的 after：第一页为 ''，后续为上一页的 next_cursor；偏移模式恒为 null */
  after: string | null
  /** 第一页带 include_total=true 获取精确总数，后续页不带 */
  includeTotal: boolean
}

/**
 * 游标分页的取页计划（后端 v2.13.16 起 `/songs` 契约）。
 *
 * 首屏 / 刷新发 `after=` + `include_total=true` —— 空 after 是后端定义的游标第一页，
 * 配合 include_total=true 一次拿到精确 total、has_more 与 next_cursor；后续页只发
 * `after=next_cursor`，默认不统计总数。limit 的口径与偏移模式一致：刷新时覆盖已加载数。
 */
export function planCursorPageRequest(input: {
  cursor: string | null
  loaded: number
  pageSize: number
  replace: boolean
}): { after: string; limit: number; includeTotal: boolean } {
  const first = input.cursor === null || input.replace
  return {
    after: first ? '' : input.cursor!,
    limit: first ? Math.max(input.pageSize, input.replace ? input.loaded : 0) : input.pageSize,
    includeTotal: first
  }
}

/**
 * 游标模式的取页序号：游标由上一页响应接力，代次与在途闸与 PageSequence 同口径。
 */
export class CursorPageSequence {
  private seq = 0
  private claim: { token: number; after: string } | null = null
  private cursor: string | null = null
  private hasMore = true

  get token(): number {
    return this.seq
  }

  get pendingCursor(): string | null {
    return this.claim?.after ?? null
  }

  /** 下一页该带的 after（null = 还没拿到游标） */
  get nextCursor(): string | null {
    return this.cursor
  }

  /** 当前代次是否已经到底（首屏请求回来前为 false，空列表首屏回来后为 true） */
  isDone(): boolean {
    return !this.hasMore
  }

  isCurrent(token: number): boolean {
    return !isStaleToken(token, this.seq)
  }

  beginRemote(input: {
    loaded: number
    pageSize: number
    replace: boolean
  }): RemotePageClaim | null {
    if (this.claim && !input.replace) return null
    const plan = planCursorPageRequest({
      cursor: this.cursor,
      loaded: input.loaded,
      pageSize: input.pageSize,
      replace: input.replace
    })
    this.seq += 1
    this.claim = { token: this.seq, after: plan.after }
    return { token: this.seq, offset: null, ...plan }
  }

  /** 响应落位时记下后端给的续页游标与是否还有下一页 */
  observe(token: number, page: { hasMore?: boolean; nextCursor?: string }): void {
    if (!this.isCurrent(token)) return
    this.hasMore = Boolean(page.hasMore)
    this.cursor = page.nextCursor ?? null
    // 后端说还有下一页却没给游标：当作到底，避免拿空游标反复拉第一页
    if (this.hasMore && !this.cursor) this.hasMore = false
  }

  settle(token: number): void {
    if (this.claim?.token === token) this.claim = null
  }

  invalidate(): number {
    this.seq += 1
    this.claim = null
    this.cursor = null
    this.hasMore = true
    return this.seq
  }
}
