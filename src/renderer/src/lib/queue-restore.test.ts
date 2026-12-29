import { describe, expect, it } from 'vitest'

import {
  initialRestoreIndices,
  mergeRestoredQueue,
  remainingRestoreIndices,
  restoreQueueRequests,
  QUEUE_RESTORE_CONCURRENCY,
  type RestoredQueueState
} from './queue-restore'

function state(
  ids: number[],
  positions: number[],
  cursor = -1
): RestoredQueueState<{ id: number }> {
  return {
    queue: ids.map((id) => ({ id })),
    order: ids.map((_, i) => i),
    cursor,
    positions
  }
}

describe('队列恢复计划', () => {
  it('当前曲排在首批第一位，并覆盖前后邻近项', () => {
    const indices = initialRestoreIndices(500, 100, 2)
    expect(indices[0]).toBe(100)
    expect(indices.slice(1).sort((a, b) => a - b)).toEqual([98, 99, 101, 102])
  })

  it('当前索引无效时只取队首，空队列为空', () => {
    expect(initialRestoreIndices(500, -1, 2)).toEqual(Array.from({ length: 16 }, (_, i) => i))
    expect(initialRestoreIndices(0, -1)).toEqual([])
  })

  it('剩余下标排除已请求项且保持原顺序', () => {
    expect(remainingRestoreIndices(8, new Set([2, 5]))).toEqual([0, 1, 3, 4, 6, 7])
  })
})

describe('恢复队列合并', () => {
  it('缺失歌曲被过滤，循环模式按原始位置排序并重定位当前游标', () => {
    const initial = state([100, 102], [100, 102], 1)
    const merged = mergeRestoredQueue(
      initial,
      new Map([
        [99, { id: 99 }],
        [101, { id: 101 }]
      ]),
      'loop'
    )
    expect(merged.queue.map((s) => s.id)).toEqual([99, 100, 101, 102])
    expect(merged.positions).toEqual([99, 100, 101, 102])
    expect(merged.order).toEqual([0, 1, 2, 3])
    // 原当前曲 102 现在位于下标 3。
    expect(merged.cursor).toBe(3)
  })

  it('随机模式保留旧顺序，只追加新歌，并保持当前曲在 order 中的游标位置', () => {
    const initial: RestoredQueueState<{ id: number }> = {
      queue: [{ id: 100 }, { id: 101 }],
      positions: [100, 101],
      order: [1, 0],
      cursor: 0
    }
    const merged = mergeRestoredQueue(
      initial,
      new Map([
        [98, { id: 98 }],
        [100, { id: 100 }],
        [101, { id: 101 }]
      ]),
      'random'
    )
    expect(merged.queue.map((s) => s.id)).toEqual([98, 100, 101])
    // 旧的随机顺序 [101,100] 映射为 [2,1]；98 追加在末尾。
    expect(merged.order).toEqual([2, 1, 0])
    expect(merged.cursor).toBe(0)
    expect(merged.order[merged.cursor]).toBe(2)
  })

  it('跨批合并保留上一批歌曲，而不是只留本批', () => {
    const first = state([100], [100])
    const second = mergeRestoredQueue(first, new Map([[101, { id: 101 }]]), 'loop')
    const third = mergeRestoredQueue(second, new Map([[99, { id: 99 }]]), 'loop')
    expect(third.queue.map((s) => s.id)).toEqual([99, 100, 101])
    expect(third.positions).toEqual([99, 100, 101])
  })

  it('没有新歌曲时返回原状态，不制造新数组', () => {
    const initial = state([1], [1])
    expect(mergeRestoredQueue(initial, new Map(), 'loop')).toBe(initial)
  })
})

describe('队列恢复请求调度', () => {
  it('首批优先当前曲，总并发不超过 4，全部下标只请求一次', async () => {
    const wanted = Array.from({ length: 80 }, (_, i) => i + 1)
    const started: number[] = []
    let inFlight = 0
    let maxInFlight = 0
    const batches: number[][] = []
    await restoreQueueRequests<{ id: number }>({
      wanted,
      currentIndex: 40,
      fetchSong: async (id) => {
        started.push(id)
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await Promise.resolve()
        inFlight -= 1
        return { id }
      },
      isActive: () => true,
      onBatch: (fetched) => batches.push([...fetched.keys()])
    })

    expect(started).toContain(41)
    expect(started.slice(0, QUEUE_RESTORE_CONCURRENCY)).toContain(41)
    expect(maxInFlight).toBeLessThanOrEqual(QUEUE_RESTORE_CONCURRENCY)
    expect(new Set(started).size).toBe(wanted.length)
    expect(started).toHaveLength(wanted.length)
    expect(batches.length).toBeGreaterThan(1)
  })

  it('给了 fetchSongs 就走批量：一批只发一次请求，缺失的 ID 按缺失处理', async () => {
    const wanted = [10, 11, 12, 13, 14, 15]
    const calls: number[][] = []
    const singles: number[] = []
    const batches: number[][] = []
    await restoreQueueRequests<{ id: number }>({
      wanted,
      currentIndex: 2,
      // 批量通道在的时候，单首通道不该被碰到
      fetchSong: async (id) => {
        singles.push(id)
        return { id }
      },
      fetchSongs: async (ids) => {
        calls.push(ids)
        // 12 号（当前曲）已被删除：后端不给键
        return new Map(ids.filter((id) => id !== 12).map((id) => [id, { id }]))
      },
      isActive: () => true,
      onBatch: (fetched) => batches.push([...fetched.keys()])
    })
    expect(singles).toEqual([])
    expect(calls).toHaveLength(1)
    // 首批下标由 initialRestoreIndices 决定：当前曲优先，再带邻居
    expect(calls[0]).toEqual([12, 10, 11, 13, 14, 15])
    expect(batches).toEqual([[0, 1, 3, 4, 5]])
  })

  it('批量通道整体失败：这一批退回逐首，之后不再试批量（老服务端没有这个接口）', async () => {
    const wanted = Array.from({ length: 40 }, (_, i) => i + 1)
    let calls = 0
    const singles: number[] = []
    const batches: number[][] = []
    await restoreQueueRequests<{ id: number }>({
      wanted,
      currentIndex: -1,
      fetchSong: async (id) => {
        singles.push(id)
        return { id }
      },
      fetchSongs: async () => {
        calls += 1
        if (calls === 1) throw new Error('网络抖动')
        // 不该再走到这里：失败一次后批量通道就停用
        throw new Error('不该再试批量')
      },
      isActive: () => true,
      onBatch: (fetched) => batches.push([...fetched.keys()])
    })
    expect(calls).toBe(1)
    // 首批（16 首）退回逐首取回来了，其余批次也全走逐首
    expect(singles.length).toBe(wanted.length)
    expect(batches[0].length).toBe(16)
  })

  it('isActive=false 后不再发起后续批次，也不提交当前结果', async () => {
    let active = true
    let requests = 0
    let batches = 0
    await restoreQueueRequests({
      wanted: [1, 2, 3],
      currentIndex: 0,
      fetchSong: async () => {
        requests += 1
        active = false
        return { id: 1 }
      },
      isActive: () => active,
      onBatch: () => {
        batches += 1
      }
    })
    // 首批 3 个请求在取消前已按并发上限发出；取消后不得再提交或进入下一批。
    expect(requests).toBe(3)
    expect(batches).toBe(0)
  })

  it('全部批次合并后队列顺序与当前曲都已就位', async () => {
    const wanted = Array.from({ length: 70 }, (_, i) => i + 1)
    let restored: RestoredQueueState<{ id: number }> | null = null
    await restoreQueueRequests<{ id: number }>({
      wanted,
      currentIndex: 30,
      fetchSong: async (id) => ({ id }),
      isActive: () => true,
      onBatch: (fetched) => {
        if (!restored) {
          const positions = [...fetched.keys()].sort((a, b) => a - b)
          restored = {
            queue: positions.map((at) => fetched.get(at)!),
            order: positions.map((_, i) => i),
            cursor: positions.indexOf(30),
            positions
          }
          return
        }
        restored = mergeRestoredQueue(restored, fetched, 'loop')
      }
    })

    expect(restored).not.toBeNull()
    const final = restored as unknown as RestoredQueueState<{ id: number }>
    expect(final.queue.map((s) => s.id)).toEqual(wanted)
    expect(final.order).toEqual(wanted.map((_, i) => i))
    expect(final.queue[final.cursor].id).toBe(31)
  })

  it('单首失败按缺失处理，不中断其余恢复', async () => {
    const songs = new Map<number, { id: number }>()
    await restoreQueueRequests<{ id: number }>({
      wanted: [1, 2, 3],
      currentIndex: 1,
      fetchSong: async (id) => {
        if (id === 2) throw new Error('404')
        return { id }
      },
      isActive: () => true,
      onBatch: (fetched) => {
        for (const [at, song] of fetched) songs.set(at, song)
      }
    })
    expect([...songs.keys()].sort((a, b) => a - b)).toEqual([0, 2])
  })
})
