import { describe, expect, it } from 'vitest'

import { identityOrder } from './play-order'
import { appendToQueue, insertNextToQueue, removeQueueIndexes, type QueueShape } from './queue-ops'

/** 队列里第 i 首就叫 i，方便按数字断言 */
const shape = (length: number, cursor = 0, order?: number[]): QueueShape<number> => ({
  queue: Array.from({ length }, (_, i) => i),
  order: order ?? identityOrder(length),
  cursor
})

/** 当前曲（按 order[cursor] 取） */
const current = (state: QueueShape<number>): number | null =>
  state.cursor >= 0 && state.cursor < state.order.length
    ? (state.queue[state.order[state.cursor]] ?? null)
    : null

const isPermutationOf = (order: number[], length: number): boolean =>
  order.length === length && [...order].sort((a, b) => a - b).every((value, i) => value === i)

describe('appendToQueue', () => {
  it('空队列入队后游标落在第一首（播放键才有目标）', () => {
    const next = appendToQueue({ queue: [], order: [], cursor: -1 }, [7, 8])
    expect(next.queue).toEqual([7, 8])
    expect(next.order).toEqual([0, 1])
    expect(next.cursor).toBe(0)
    expect(current(next)).toBe(7)
  })

  it('非空队列入队不动游标，新歌排在队尾', () => {
    const next = appendToQueue(shape(2, 1), [9])
    expect(next.queue).toEqual([0, 1, 9])
    expect(next.order).toEqual([0, 1, 2])
    expect(next.cursor).toBe(1)
    expect(current(next)).toBe(1)
  })

  it('空数组入队是空操作', () => {
    const before = shape(2, 0)
    expect(appendToQueue(before, [])).toBe(before)
  })
})

describe('insertNextToQueue（下一首播放）', () => {
  it('非随机模式：插在当前曲之后，下一首就是新歌', () => {
    const next = insertNextToQueue(shape(3, 0), [99])
    expect(next.queue).toEqual([0, 99, 1, 2])
    expect(next.order).toEqual([0, 1, 2, 3])
    expect(current(next)).toBe(0)
    // 下一首（游标后一格）
    expect(next.queue[next.order[next.cursor + 1]]).toBe(99)
  })

  it('随机模式：按队列下标插队，旧下标整体后移，顺序仍是完整排列', () => {
    // 播放顺序 A(2) → 0 → 3 → 1，当前是 2
    const next = insertNextToQueue(shape(4, 0, [2, 0, 3, 1]), [99])
    expect(next.queue).toEqual([0, 1, 2, 99, 3])
    expect(next.order).toEqual([2, 3, 0, 4, 1])
    expect(current(next)).toBe(2)
    expect(next.queue[next.order[next.cursor + 1]]).toBe(99)
    expect(isPermutationOf(next.order, 5)).toBe(true)
  })

  it('一次插多首也保持「紧跟当前曲」', () => {
    const next = insertNextToQueue(shape(3, 1), [98, 99])
    expect(next.queue).toEqual([0, 1, 98, 99, 2])
    expect(current(next)).toBe(1)
    // 当前曲在第 1 格，两首新歌紧接其后（第 2、3 格），原来的第 2 首顺延到最后
    expect(next.order.slice(1, 4)).toEqual([1, 2, 3])
    expect(next.queue[next.order[4] as number]).toBe(2)
  })

  it('还没起播（游标越界）时退化成追加', () => {
    const next = insertNextToQueue(shape(2, -1), [99])
    expect(next.queue).toEqual([0, 1, 99])
    expect(next.cursor).toBe(0)
  })
})

describe('removeQueueIndexes', () => {
  it('删非当前曲：游标跟着同一首歌走', () => {
    // 顺序 2 → 0 → 1，当前是 2
    const next = removeQueueIndexes(shape(3, 0, [2, 0, 1]), [1])
    expect(next.removedCurrent).toBe(false)
    expect(next.queue).toEqual([0, 2])
    expect(current(next)).toBe(2)
    expect(isPermutationOf(next.order, 2)).toBe(true)
  })

  it('删当前曲：游标停在接替它的那一首上（不再留 -1 让声音继续响）', () => {
    // 顺序 2 → 0 → 3 → 1，当前是 2
    const next = removeQueueIndexes(shape(4, 0, [2, 0, 3, 1]), [2])
    expect(next.removedCurrent).toBe(true)
    expect(next.queue).toEqual([0, 1, 3])
    expect(current(next)).toBe(0)
    expect(next.order).toEqual([0, 2, 1])
  })

  it('删当前曲且它在队尾：游标钳回最后一格（不越界）', () => {
    const next = removeQueueIndexes(shape(3, 2), [2])
    expect(next.removedCurrent).toBe(true)
    expect(next.cursor).toBe(1)
    expect(current(next)).toBe(1)
  })

  it('删光：队列、顺序清空，游标回到 -1', () => {
    const next = removeQueueIndexes(shape(2, 0), [0, 1])
    expect(next.queue).toEqual([])
    expect(next.order).toEqual([])
    expect(next.cursor).toBe(-1)
    expect(next.removedCurrent).toBe(true)
  })

  it('空 indexes 是空操作（引用都不换）', () => {
    const before = shape(2, 0)
    const next = removeQueueIndexes(before, [])
    expect(next.queue).toBe(before.queue)
    expect(next.order).toBe(before.order)
    expect(next.removedCurrent).toBe(false)
  })
})
