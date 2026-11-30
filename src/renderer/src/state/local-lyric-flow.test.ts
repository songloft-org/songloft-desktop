/**
 * 本地文件歌词的**时序**集成测试（useLocalFiles ↔ player-core ↔ local-lyrics）。
 *
 * ★ 复现的正是真机时序：双击文件 → 立刻起播（此刻元数据还没读回来，loadLyrics
 *   拿到空）→ 元数据 IPC 几秒后到货（可能带着内嵌/同名/LRCLIB 歌词）→
 *   enrichLocalSongs 写 setLocalLyric 并触发 reloadLyrics → 大屏/歌词窗出词。
 *   player-core.test 只验「文本已在时直接解析」，这条「晚到再装」的线没有覆盖。
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoreApi, UseBoundStore } from 'zustand'

import type { PlayerState } from './player-core'
import { installMediaStubs, type MediaElementStub } from './test-media-stub'
import type { LocalMeta } from '@shared/local-file'
import type {
  playLocalFileAt as PlayLocalFileAt,
  useLocalFiles as UseLocalFilesStore
} from './useLocalFiles'

const { metadataGate, settingsStub, patchSpy } = vi.hoisted(() => ({
  /** metadata IPC 的放行闸：用例在起播之后才 resolve，模拟「元数据比起播晚到」 */
  metadataGate: { release: null as ((meta: unknown) => void) | null },
  settingsStub: {
    volume: 0.8,
    playMode: 'loop' as const,
    quality: 'original' as const,
    volumeNormalize: false,
    accentFromCover: false,
    recentSongIds: [] as number[],
    recentLocalPaths: [] as string[]
  },
  patchSpy: vi.fn(async (_patch: unknown): Promise<unknown> => undefined)
}))

vi.mock('./useSettings', () => ({
  useSettings: {
    getState: () => ({
      settings: settingsStub,
      patch: patchSpy,
      setCoverAccent: () => undefined
    })
  }
}))

vi.mock('./useAuth', () => ({
  useAuth: {
    getState: () => ({ client: null, status: 'authenticated', guest: true }),
    resourceContext: () => ({ baseUrl: 'http://srv', accessToken: 'tk' })
  },
  resourceContext: () => ({ baseUrl: 'http://srv', accessToken: 'tk' })
}))

vi.mock('@/api/endpoints', () => ({
  getSong: vi.fn(async () => null),
  getLyric: vi.fn(async () => ({})),
  reportPlayed: vi.fn(async () => undefined),
  prefetchSong: vi.fn(async () => undefined)
}))

vi.mock('@/lib/accent', () => ({ fetchCoverAccentFor: vi.fn(async () => null) }))

let playerCore: UseBoundStore<StoreApi<PlayerState>>
let useLocalFiles: typeof UseLocalFilesStore
let playLocalFileAt: typeof PlayLocalFileAt
let media: MediaElementStub

const LYRIC_TEXT = '[00:01.00]第一句\n[00:02.00]第二句'

function metaWith(overrides: Partial<LocalMeta> = {}): LocalMeta {
  return {
    path: '/music/夜曲.flac',
    title: '夜曲',
    artist: '周杰伦',
    album: '十一月的萧邦',
    albumArtist: null,
    year: null,
    genre: null,
    track: null,
    duration: 240,
    coverDataUrl: null,
    lyrics: LYRIC_TEXT,
    ...overrides
  }
}

/** 把挂起的微任务与零延时定时器跑完 */
const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0)
}

beforeAll(async () => {
  const stubs = installMediaStubs(async () => undefined)
  media = stubs.media
  const w = (globalThis as unknown as { window: Record<string, unknown> }).window
  const songloft = w.songloft as Record<string, unknown>
  songloft.localFiles = {
    metadata: (_path: string, _force?: boolean) =>
      new Promise((resolve) => {
        metadataGate.release = resolve
      }),
    onPending: () => () => undefined,
    takePending: async () => [],
    open: async () => []
  }
  // 全局垫片必须在 import 之前装好（见 test-media-stub.ts 的说明）
  const pc = await import('./player-core')
  playerCore = pc.playerCore
  pc.primeAudio()
  ;({ useLocalFiles, playLocalFileAt } = await import('./useLocalFiles'))
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  media.reset()
  playerCore.getState().clearQueue()
  useLocalFiles.getState().clear()
  metadataGate.release = null
})

afterEach(() => {
  vi.useRealTimers()
})

describe('本地文件的歌词时序（晚到的元数据也要能出词）', () => {
  it('起播时元数据未到 → 歌词为空；元数据到货后自动补装', async () => {
    useLocalFiles.getState().add(['/music/夜曲.flac'])
    playLocalFileAt(0)

    expect(playerCore.getState().currentSong()?.id).toBeLessThan(0)
    // 元数据还在路上：loadLyrics 此时拿不到文本，歌词先空着
    await flush()
    expect(playerCore.getState().lyrics.lines).toHaveLength(0)

    // 元数据 IPC 这时才回来（带内嵌歌词）
    metadataGate.release?.(metaWith())
    await flush()

    // enrichLocalSongs 写 setLocalLyric 并触发 reloadLyrics —— 歌词必须补上
    expect(playerCore.getState().lyrics.lines).toHaveLength(2)
  })

  it('元数据到货但这首歌没有歌词文本：不触发补装，保持空', async () => {
    // ★ 用不同的文件路径：local-lyrics 的映射是模块级的、不随 clear() 清空，
    //   上一例写过的歌词会借同一 id 泄进这一例
    useLocalFiles.getState().add(['/music/晴天.flac'])
    playLocalFileAt(0)
    await flush()
    expect(playerCore.getState().lyrics.lines).toHaveLength(0)

    metadataGate.release?.(metaWith({ path: '/music/晴天.flac', lyrics: null }))
    await flush()

    expect(playerCore.getState().lyrics.lines).toHaveLength(0)
  })

  it('元数据先于起播到货（收件箱已补齐）：起播即有歌词', async () => {
    useLocalFiles.getState().add(['/music/夜曲.flac'])
    metadataGate.release?.(metaWith())
    await flush()
    expect(useLocalFiles.getState().lyrics[useLocalFiles.getState().songs[0]!.id]).toBe(LYRIC_TEXT)

    playLocalFileAt(0)
    await flush()
    expect(playerCore.getState().lyrics.lines).toHaveLength(2)
  })
})
