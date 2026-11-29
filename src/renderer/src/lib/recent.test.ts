import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { resolveRecentSongs } from './recent'

const ok = (id: number) => ({ id, title: `歌 ${id}` })

describe('resolveRecentSongs', () => {
  it('全部命中：按记录顺序返回，missing 为空', async () => {
    const fetchSong = vi.fn(async (id: number) => ok(id))
    const { songs, missing } = await resolveRecentSongs([3, 1, 2], fetchSong)
    expect(songs).toEqual([ok(3), ok(1), ok(2)])
    expect(missing).toEqual([])
    expect(fetchSong).toHaveBeenCalledTimes(3)
  })

  it('404 归入 missing，不进 songs；顺序保持记录序', async () => {
    const fetchSong = vi.fn(async (id: number) => {
      if (id === 2 || id === 7) throw new ApiError('not found', 404, '/songs/2', null)
      return ok(id)
    })
    const { songs, missing } = await resolveRecentSongs([1, 2, 3, 7], fetchSong)
    expect(songs).toEqual([ok(1), ok(3)])
    expect(missing).toEqual([2, 7])
  })

  it('非 404 失败既不进 songs 也不进 missing（记录保留待重试）', async () => {
    const fetchSong = vi.fn(async (id: number) => {
      if (id === 2) throw new ApiError('boom', 500, '/songs/2', null)
      if (id === 3) throw new Error('network down')
      return ok(id)
    })
    const { songs, missing } = await resolveRecentSongs([1, 2, 3], fetchSong)
    expect(songs).toEqual([ok(1)])
    expect(missing).toEqual([])
  })

  it('空记录直接返回空，不发起任何请求', async () => {
    const fetchSong = vi.fn()
    const { songs, missing } = await resolveRecentSongs([], fetchSong)
    expect(songs).toEqual([])
    expect(missing).toEqual([])
    expect(fetchSong).not.toHaveBeenCalled()
  })

  it('非数字 id 视为失效记录', async () => {
    const fetchSong = vi.fn(async (id: number) => ok(id))
    const { songs, missing } = await resolveRecentSongs(['x' as unknown as number, 1], fetchSong)
    expect(songs).toEqual([ok(1)])
    expect(missing).toEqual([NaN])
  })
})
