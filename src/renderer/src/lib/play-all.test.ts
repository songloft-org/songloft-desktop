import { describe, expect, it, vi } from 'vitest'

import type { LoadAll, LoadAllResult } from './infinite'
import { playAllSongs } from './play-all'

type Song = { id: number }
const song = (id: number): Song => ({ id })

describe('playAllSongs', () => {
  it('先以已在手的歌起播，续拉分页按 id 去重追加到队尾', async () => {
    const loadAll: LoadAll<Song> = async (onPage) => {
      onPage?.([song(2), song(3)])
      onPage?.([song(3), song(4)]) // 3 是重复页带回的旧歌
      return 'complete'
    }
    const play = vi.fn()
    const append = vi.fn()

    const result = await playAllSongs({ initial: [song(1)], loadAll, play, append })

    expect(result).toBe('complete')
    expect(play).toHaveBeenCalledTimes(1)
    expect(play).toHaveBeenCalledWith([song(1)])
    expect(append).toHaveBeenNthCalledWith(1, [song(2), song(3)])
    expect(append).toHaveBeenNthCalledWith(2, [song(4)])
  })

  it('首屏还没回来时以续拉的第一页起播，后续页才追加', async () => {
    const loadAll: LoadAll<Song> = async (onPage) => {
      onPage?.([song(1)])
      onPage?.([song(2)])
      return 'complete'
    }
    const play = vi.fn()
    const append = vi.fn()

    const result = await playAllSongs({ initial: [], loadAll, play, append })

    expect(result).toBe('complete')
    expect(play).toHaveBeenCalledTimes(1)
    expect(play).toHaveBeenCalledWith([song(1)])
    expect(append).toHaveBeenCalledTimes(1)
    expect(append).toHaveBeenCalledWith([song(2)])
  })

  it('起播不等 loadAll 收场（首屏 / 分页在途也能立刻出声）', async () => {
    let release!: (result: LoadAllResult) => void
    const pending = new Promise<LoadAllResult>((resolve) => {
      release = resolve
    })
    const play = vi.fn()
    const append = vi.fn()

    const running = playAllSongs({
      initial: [song(1)],
      loadAll: () => pending,
      play,
      append
    })
    expect(play).toHaveBeenCalledWith([song(1)])

    release('complete')
    expect(await running).toBe('complete')
    expect(append).not.toHaveBeenCalled()
  })

  it('续拉失败会有限重试，成功一次就收手', async () => {
    let calls = 0
    const loadAll: LoadAll<Song> = async () => {
      calls += 1
      return calls === 1 ? 'failed' : 'complete'
    }
    const sleep = vi.fn(async () => {})

    const result = await playAllSongs({
      initial: [song(1)],
      loadAll,
      play: vi.fn(),
      append: vi.fn(),
      sleep
    })

    expect(result).toBe('complete')
    expect(calls).toBe(2)
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(sleep).toHaveBeenCalledWith(400)
  })

  it('反复失败返回 incomplete 而不是假装完整', async () => {
    let calls = 0
    const loadAll: LoadAll<Song> = async () => {
      calls += 1
      return 'failed'
    }
    const sleep = vi.fn(async () => {})

    const result = await playAllSongs({
      initial: [song(1)],
      loadAll,
      play: vi.fn(),
      append: vi.fn(),
      sleep
    })

    expect(result).toBe('incomplete')
    expect(calls).toBe(2)
    expect(sleep).toHaveBeenCalledTimes(1)
  })

  it('列表身份变更（cancelled）不重试、不接队尾', async () => {
    const loadAll = vi.fn(async (): Promise<LoadAllResult> => 'cancelled')
    const play = vi.fn()
    const append = vi.fn()

    const result = await playAllSongs({ initial: [song(1)], loadAll, play, append })

    expect(result).toBe('cancelled')
    expect(loadAll).toHaveBeenCalledTimes(1)
    expect(play).toHaveBeenCalledTimes(1)
    expect(append).not.toHaveBeenCalled()
  })

  it('整份筛选确实是空的时候返回 empty', async () => {
    const loadAll = vi.fn(async (): Promise<LoadAllResult> => 'complete')
    const play = vi.fn()
    const append = vi.fn()

    const result = await playAllSongs({ initial: [], loadAll, play, append })

    expect(result).toBe('empty')
    expect(loadAll).toHaveBeenCalledTimes(1)
    expect(play).not.toHaveBeenCalled()
    expect(append).not.toHaveBeenCalled()
  })
})
