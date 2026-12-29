import { describe, expect, it } from 'vitest'

import {
  CursorPageSequence,
  LIST_PREFETCH_MARGIN,
  PageSequence,
  mergePage,
  planPageRequest,
  planCursorPageRequest,
  prefetchReached,
  prefetchRootMargin
} from './list-prefetch'

describe('预取距离', () => {
  it('比原来的 240px 更早触发，且 rootMargin 用的是同一个数', () => {
    expect(LIST_PREFETCH_MARGIN).toBeGreaterThan(240)
    expect(prefetchRootMargin()).toBe(`${LIST_PREFETCH_MARGIN}px 0px`)
    expect(prefetchRootMargin()).toMatch(/^640px 0px$/)
  })

  it('外滚页面：以视口高度为底边', () => {
    // 哨兵距视口底 600px（< 640）→ 提前触发
    expect(prefetchReached({ sentinelTop: 1000, containerBottom: null, viewportHeight: 400 })).toBe(
      true
    )
    // 距底 700px（> 640）→ 还不触发
    expect(prefetchReached({ sentinelTop: 1100, containerBottom: null, viewportHeight: 400 })).toBe(
      false
    )
  })

  it('内滚容器：以容器可视底边为底边，不看视口', () => {
    const args = { sentinelTop: 900, viewportHeight: 2000 }
    expect(prefetchReached({ ...args, containerBottom: 500 })).toBe(true)
    expect(prefetchReached({ ...args, containerBottom: 100 })).toBe(false)
  })

  it('自定义 margin 生效（测试与调参用）', () => {
    const base = { sentinelTop: 900, containerBottom: null, viewportHeight: 400 }
    expect(prefetchReached({ ...base, margin: 100 })).toBe(false)
    expect(prefetchReached({ ...base, margin: 600 })).toBe(true)
  })
})

describe('取页计划', () => {
  it('滚动翻页：offset = 已加载数，limit = 页大小', () => {
    expect(planPageRequest({ loaded: 30, pageSize: 30, replace: false })).toEqual({
      offset: 30,
      limit: 30
    })
  })

  it('首挂与刷新：offset 归零，刷新时 limit 覆盖已加载数', () => {
    expect(planPageRequest({ loaded: 0, pageSize: 30, replace: false })).toEqual({
      offset: 0,
      limit: 30
    })
    expect(planPageRequest({ loaded: 90, pageSize: 30, replace: true })).toEqual({
      offset: 0,
      limit: 90
    })
    // 已加载不足一页：不留空窗，仍按一页取
    expect(planPageRequest({ loaded: 0, pageSize: 30, replace: true })).toEqual({
      offset: 0,
      limit: 30
    })
  })

  it('连续页首尾相接，不重叠不留空', () => {
    let loaded = 0
    const pages: Array<[number, number]> = []
    for (let i = 0; i < 4; i += 1) {
      const plan = planPageRequest({ loaded, pageSize: 30, replace: false })
      pages.push([plan.offset, plan.offset + plan.limit])
      loaded += plan.limit
    }
    expect(pages).toEqual([
      [0, 30],
      [30, 60],
      [60, 90],
      [90, 120]
    ])
  })
})

describe('游标取页计划', () => {
  it('首屏与刷新：after 为空串、include_total=true 拿精确总数', () => {
    expect(
      planCursorPageRequest({ cursor: null, loaded: 0, pageSize: 30, replace: false })
    ).toEqual({
      after: '',
      limit: 30,
      includeTotal: true
    })
    expect(
      planCursorPageRequest({ cursor: 'ts,9', loaded: 90, pageSize: 30, replace: true })
    ).toEqual({
      after: '',
      limit: 90,
      includeTotal: true
    })
  })

  it('后续页只带 next_cursor，不带 include_total', () => {
    expect(
      planCursorPageRequest({
        cursor: '2026-12-01T00:00:00Z,9',
        loaded: 30,
        pageSize: 30,
        replace: false
      })
    ).toEqual({
      after: '2026-12-01T00:00:00Z,9',
      limit: 30,
      includeTotal: false
    })
  })
})

describe('游标取页序号', () => {
  it('游标由响应接力、翻页时不统计总数，同一时刻只有一页在途', () => {
    const seq = new CursorPageSequence()
    const first = seq.beginRemote({ loaded: 0, pageSize: 30, replace: false })!
    expect(first).toMatchObject({ after: '', limit: 30, includeTotal: true, offset: null })
    expect(seq.beginRemote({ loaded: 0, pageSize: 30, replace: false })).toBeNull()
    seq.observe(first.token, { hasMore: true, nextCursor: '2026-12-01T00:00:00Z,30' })
    expect(seq.isDone()).toBe(false)
    seq.settle(first.token)

    const second = seq.beginRemote({ loaded: 30, pageSize: 30, replace: false })!
    expect(second).toMatchObject({
      after: '2026-12-01T00:00:00Z,30',
      limit: 30,
      includeTotal: false
    })
    seq.observe(second.token, { hasMore: false })
    expect(seq.isDone()).toBe(true)
  })

  it('刷新顶掉在途那一轮并回到第一页，作废后旧响应一律丢弃', () => {
    const seq = new CursorPageSequence()
    const inflight = seq.beginRemote({ loaded: 30, pageSize: 30, replace: false })!
    seq.observe(inflight.token, { hasMore: true, nextCursor: 'ts,30' })
    const refresh = seq.beginRemote({ loaded: 30, pageSize: 30, replace: true })!
    expect(refresh).toMatchObject({ after: '', limit: 30, includeTotal: true })
    expect(seq.isCurrent(inflight.token)).toBe(false)
    seq.observe(inflight.token, { hasMore: false })
    // 旧响应不能改写新一代的到底状态
    expect(seq.isDone()).toBe(false)
    seq.invalidate()
    expect(seq.isCurrent(refresh.token)).toBe(false)
    expect(seq.pendingCursor).toBeNull()
    expect(seq.isDone()).toBe(false)
  })

  it('后端说还有下一页却没给游标时当作到底，避免拿空游标反复拉第一页', () => {
    const seq = new CursorPageSequence()
    const first = seq.beginRemote({ loaded: 0, pageSize: 30, replace: false })!
    seq.observe(first.token, { hasMore: true })
    expect(seq.isDone()).toBe(true)
  })
})

describe('取页序号', () => {
  it('同一时刻只有一个 offset 在途：第二次 begin 让路', () => {
    const seq = new PageSequence()
    expect(seq.begin({ loaded: 0, pageSize: 30, replace: false })).toMatchObject({ offset: 0 })
    expect(seq.begin({ loaded: 0, pageSize: 30, replace: false })).toBeNull()
    expect(seq.pendingOffset).toBe(0)
  })

  it('落位后可以取下一页，offset 接上', () => {
    const seq = new PageSequence()
    const first = seq.begin({ loaded: 0, pageSize: 30, replace: false })!
    seq.settle(first.token)
    expect(seq.pendingOffset).toBeNull()
    expect(seq.begin({ loaded: 30, pageSize: 30, replace: false })).toMatchObject({ offset: 30 })
  })

  it('整表重取可以顶掉在途那一轮，并以新代次接管', () => {
    const seq = new PageSequence()
    const inflight = seq.begin({ loaded: 30, pageSize: 30, replace: false })!
    const refresh = seq.begin({ loaded: 30, pageSize: 30, replace: true })!
    expect(refresh.offset).toBe(0)
    expect(seq.isCurrent(inflight.token)).toBe(false)
    expect(seq.isCurrent(refresh.token)).toBe(true)
    // 旧的一页回来时不能释放新那一轮的闸
    seq.settle(inflight.token)
    expect(seq.pendingOffset).toBe(0)
  })

  it('作废后旧代次的响应一律丢弃，闸也松开', () => {
    const seq = new PageSequence()
    const inflight = seq.begin({ loaded: 0, pageSize: 30, replace: false })!
    seq.invalidate()
    expect(seq.isCurrent(inflight.token)).toBe(false)
    expect(seq.pendingOffset).toBeNull()
    // 作废后仍可立刻开新一轮
    expect(seq.begin({ loaded: 0, pageSize: 30, replace: false })).toMatchObject({ offset: 0 })
  })
})

describe('合并一页', () => {
  it('追加保留已加载项；刷新以服务端返回为准（数据可能变少）', () => {
    expect(mergePage([1, 2], { items: [3, 4], total: 4 }, false)).toEqual({
      items: [1, 2, 3, 4],
      total: 4
    })
    expect(mergePage([1, 2, 3], { items: [1], total: 1 }, true)).toEqual({
      items: [1],
      total: 1
    })
  })
})
