/**
 * 列表分页的**预取距离**与**取页计划**（纯函数，可单测）。
 *
 * ★ 为什么要把 240 抬大：哨兵在「距底 240px」才触发，而一页 30 行 ≈ 840px 内容、一次请求
 *   在真机上要 200–450ms —— 用户滚到底时那页往往还在路上，看到的就是停住等。预取距离必须
 *   大于「一页的高度」再加上「一次请求的时间 × 滚动速度」，才谈得上到底前就位。
 * ★ 为什么单独成模块：这个数字以前在 `infinite.tsx` 里出现四次（两个 hook 的 IO 与链式
 *   补载各一份），改一处漏三处；几何判断（外滚页面 vs 内滚容器）也各写一遍，容易漂。
 * ★ 取页计划与「过期响应」判定也在这里：offset 由已加载数量算出、代次由调用方递增 ——
 *   同一时刻只允许一个 offset 在途的闸仍在 hook 里，这里只保证算出来的 offset 不重复。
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
