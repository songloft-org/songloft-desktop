import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoreApi, UseBoundStore } from 'zustand'

import type * as Endpoints from '@/api/endpoints'
import { getLyric, reportPlayed } from '@/api/endpoints'
import type { Song } from '@shared/types'

import type { PlayerState } from './player-core'
import { installMediaStubs, type MediaElementStub } from './test-media-stub'

/*
 * ══════════════════════════════════════════════════════════════════════════════
 * player-core 的**媒体元素接线**：换源时 src 挂没挂上、事件怎么改变状态、
 * 失败之后的重试链有没有真的落到 audio 上。
 *
 * ★ 为什么这组用例要自己垫 DOM：player-core 在**模块求值那一刻**就把 `<video>` 建出来了，
 *   而仓库的 vitest 是 node 环境、没有 jsdom。垫片见 test-media-stub.ts。
 * ★ 依赖的 store 全部打桩（useSettings / useAuth / endpoints / accent）：这条用例要验的是
 *   「接线」，不是设置读写或网络 —— 真模块会把 DOM 与 IPC 一并拖进来。
 * ══════════════════════════════════════════════════════════════════════════════
 */

const { fakeClient, settingsStub, trayUpdate, patchSpy, localLyricRef, queueSongs, authStub } =
  vi.hoisted(() => {
    /** `GET /songs/{id}` 的假后端：missing 里的 id 当 404，其余从 map 取 */
    const queueSongs = {
      map: new Map<number, unknown>(),
      missing: new Set<number>()
    }
    /** 会话状态可切换（本机文件队列那一份只在免登录时写） */
    const authStub = { status: 'authenticated' }
    return {
      trayUpdate: vi.fn(async (_snapshot: unknown): Promise<void> => undefined),
      patchSpy: vi.fn(async (_patch: unknown): Promise<unknown> => undefined),
      localLyricRef: { text: null as string | null },
      queueSongs,
      authStub,
      settingsStub: {
        volume: 0.8,
        playMode: 'loop' as const,
        quality: 'original' as const,
        volumeNormalize: false,
        accentFromCover: false,
        recentSongIds: [] as number[],
        recentLocalPaths: [] as string[],
        lastQueue: [] as number[],
        lastQueueIndex: -1,
        lastQueueContext: null as { type: string; key: string } | null,
        lastPosition: 0,
        lastPositionSongId: -1,
        lastLocalQueue: [] as string[],
        lastLocalQueueIndex: -1,
        // 只放这两条用例关心的项：其余 uiSettings 字段这条链路都不读
        uiSettings: { rememberProgress: true, autoNext: true }
      },
      fakeClient: {
        request: async (path: string, options?: { body?: unknown }) => {
          // POST /songs/batch：按 ID 批量取歌（v2.13.16 起，队列恢复走这条）
          if (path === '/songs/batch') {
            const body = options?.body as { ids?: number[] } | undefined
            const songs: Record<string, unknown> = {}
            for (const id of body?.ids ?? []) {
              if (!queueSongs.missing.has(id) && queueSongs.map.has(id)) {
                songs[String(id)] = queueSongs.map.get(id)
              }
            }
            return { songs }
          }
          const match = /^\/songs\/(\d+)$/.exec(path)
          if (!match) return { tracks: [] }
          const id = Number(match[1])
          if (queueSongs.missing.has(id)) throw new Error('404')
          return queueSongs.map.get(id) ?? { tracks: [] }
        }
      }
    }
  })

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
    getState: () => ({
      client: authStub.status === 'authenticated' ? fakeClient : null,
      status: authStub.status
    })
  },
  resourceContext: () => ({ baseUrl: 'http://srv', accessToken: 'tk' })
}))

vi.mock('@/api/endpoints', async (importOriginal) => {
  /*
   * getSongsBatch 用真实现：它把请求交给 fakeClient，而 fakeClient 认得 /songs/batch
   * （见下面 request 的分支）—— 队列恢复的批量路径因此走的是与生产一致的代码。
   */
  const actual = await importOriginal<typeof Endpoints>()
  return {
    ...actual,
    getSong: vi.fn(async () => null),
    getLyric: vi.fn(async () => ({})),
    reportPlayed: vi.fn(async () => undefined),
    prefetchSong: vi.fn(async () => undefined)
  }
})

vi.mock('@/lib/accent', () => ({ fetchCoverAccentFor: vi.fn(async () => null) }))

vi.mock('./local-lyrics', () => ({
  getLocalLyric: () => localLyricRef.text,
  setLocalLyric: () => undefined
}))

/** 队列里第 n 首放 `/songs/n/play`（后端相对路径，播放地址由 buildSongUrl 拼） */
function song(id: number, extra: Partial<Song> = {}): Song {
  return {
    id,
    type: 'remote',
    title: `歌${id}`,
    artist: null,
    album: null,
    year: 0,
    genre: null,
    language: null,
    style: null,
    duration: 200,
    file_path: null,
    url: `/api/v1/songs/${id}/play`,
    cover_url: null,
    lyric_url: null,
    lyric_remote_url: null,
    file_size: 0,
    format: 'mp3',
    bit_rate: 0,
    sample_rate: 0,
    source_url: null,
    source_cover_url: null,
    is_live: false,
    is_video: false,
    added_at: '',
    updated_at: '',
    ...extra
  }
}

let playerCore: UseBoundStore<StoreApi<PlayerState>>
let media: MediaElementStub
/** 退出握手要等的那一次落盘（见 player-core 的 flushSessionState） */
let flushSessionState: () => Promise<void>

/** 把挂起的微任务与零延时定时器跑完（换源、step 里的 await 都靠它落位） */
const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0)
}

beforeAll(async () => {
  const stubs = installMediaStubs(trayUpdate)
  media = stubs.media
  // 全局垫片必须在 import 之前装好（见 test-media-stub.ts 的说明）
  const mod = await import('./player-core')
  playerCore = mod.playerCore
  flushSessionState = mod.flushSessionState
  mod.primeAudio()
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  localLyricRef.text = null
  queueSongs.map.clear()
  queueSongs.missing.clear()
  settingsStub.lastQueue = []
  settingsStub.lastQueueIndex = -1
  settingsStub.lastQueueContext = null
  settingsStub.lastPosition = 0
  settingsStub.lastPositionSongId = -1
  settingsStub.uiSettings.rememberProgress = true
  settingsStub.uiSettings.autoNext = true
  authStub.status = 'authenticated'
  media.reset()
  // 模块级记账（attempt / consecutiveFailures / pendingSwitch）由 clearQueue 一并复位
  playerCore.getState().clearQueue()
  playerCore.setState({
    error: null,
    status: null,
    playing: false,
    buffering: false,
    // 音量是模块级状态，别让上一个用例的 setVolume 漏到下一个（「音量钳在 0–1」会改成 0）
    volume: settingsStub.volume
  })
  /*
   * 模块级的落盘定时器可能在 beforeAll 那一次（primeAudio，当时用的还是真定时器）就挂上了：
   * 不清掉的话，后面每个用例都会因为 `queueTimer !== null` 而再也不排新的写盘。
   * flushSessionState 正好是「撤掉那颗定时器 + 立刻写一次」的入口，写完把调用记录抹掉即可。
   */
  void flushSessionState()
  patchSpy.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('起播：地址与状态落到媒体元素上', () => {
  it('把后端播放地址（带 token）挂到 audio，并摆出「正在获取音源」', async () => {
    await playerCore.getState().playSongs([song(1), song(2)], 0, null)

    expect(media.src).toBe('http://srv/api/v1/songs/1/play?access_token=tk')
    expect(media.volume).toBe(0.8)
    expect(playerCore.getState().currentSong()?.id).toBe(1)
    expect(playerCore.getState().status).toBe('正在获取音源…')
    expect(playerCore.getState().buffering).toBe(true)
  })

  it('playing 事件把提示与加载态收掉，才算真的在放', async () => {
    await playerCore.getState().playSongs([song(1)], 0, null)
    media.emit('playing')

    expect(playerCore.getState().playing).toBe(true)
    expect(playerCore.getState().buffering).toBe(false)
    expect(playerCore.getState().status).toBeNull()
  })

  it('本地文件出声后记路径到最近播放，不走服务端', async () => {
    const local = song(-1, { type: 'local', file_path: '/music/夜曲.flac' })
    await playerCore.getState().playSongs([local], 0, null)
    media.emit('playing')
    await flush()

    expect(patchSpy).toHaveBeenCalledWith({ recentLocalPaths: ['/music/夜曲.flac'] })
    expect(settingsStub.recentSongIds).toEqual([])
  })

  it('电台出声只上报后端，不进最近播放记录', async () => {
    const radio = song(9, { type: 'radio' })
    await playerCore.getState().playSongs([radio], 0, null)
    media.emit('playing')
    await flush()

    expect(vi.mocked(reportPlayed)).toHaveBeenCalledWith(
      expect.anything(),
      9,
      expect.objectContaining({ type: 'play' })
    )
    expect(patchSpy).not.toHaveBeenCalledWith(expect.objectContaining({ recentSongIds: [9] }))
  })

  it('普通歌曲出声后照记最近播放（电台是唯一被剔除的）', async () => {
    await playerCore.getState().playSongs([song(1)], 0, null)
    media.emit('playing')
    await flush()

    expect(patchSpy).toHaveBeenCalledWith({ recentSongIds: [1] })
  })

  it('本地文件有内嵌/同名歌词时直接解析本地文本，不问后端', async () => {
    localLyricRef.text = '[00:01.00]第一句\n[00:02.00]第二句'
    const local = song(-7, { type: 'local', file_path: '/music/夜曲.flac' })
    await playerCore.getState().playSongs([local], 0, null)
    media.emit('playing')
    await flush()

    expect(playerCore.getState().lyrics.lines).toHaveLength(2)
    expect(getLyric).not.toHaveBeenCalled()
  })

  it('服务器的本地档后端没词时退到本地补全文本（大屏不该空着）', async () => {
    // getLyric 桩默认回空 payload（后端没扫出歌词的那批）；远程补全曾把 LRCLIB 文本写进来
    localLyricRef.text = '[00:01.00]补到的第一句\n[00:02.00]补到的第二句'
    const serverLocal = song(31, { type: 'local', lyric_url: null })
    await playerCore.getState().playSongs([serverLocal], 0, null)
    await flush()

    expect(getLyric).toHaveBeenCalled()
    expect(playerCore.getState().lyrics.lines).toHaveLength(2)
    expect(playerCore.getState().lyricFailed).toBe(false)
  })

  it('服务器本地档后端有词时用后端的，不退本地文本', async () => {
    vi.mocked(getLyric).mockResolvedValueOnce({
      lyric: '[00:01.00]服务器歌词',
      tlyric: '',
      rlyric: '',
      lxlyric: ''
    })
    localLyricRef.text = '[00:05.00]本地兜底'
    const serverLocal = song(32, { type: 'local', lyric_url: null })
    await playerCore.getState().playSongs([serverLocal], 0, null)
    await flush()

    expect(playerCore.getState().lyrics.lines).toHaveLength(1)
    expect(playerCore.getState().lyrics.lines[0]?.text).toBe('服务器歌词')
  })

  it('换歌重新挂 src（不是复用同一个地址）', async () => {
    await playerCore.getState().playSongs([song(1), song(2)], 0, null)
    media.emit('playing')

    await playerCore.getState().jumpTo(1)

    expect(media.src).toBe('http://srv/api/v1/songs/2/play?access_token=tk')
    expect(playerCore.getState().currentSong()?.id).toBe(2)
  })
})

describe('媒体事件的归属判定', () => {
  it('旧地址迟到的 error 不算到新歌头上', async () => {
    await playerCore.getState().playSongs([song(1), song(2)], 0, null)
    media.emit('playing')
    const staleSrc = media.src

    await playerCore.getState().jumpTo(1) // 已经换成第 2 首
    // 模拟「旧地址的事件这时才到」：src 被人为改回去再报错
    media.src = staleSrc
    media.error = { code: 4 }
    media.emit('error')

    expect(playerCore.getState().status).toBe('正在获取音源…')
    expect(playerCore.getState().error).toBeNull()
  })

  it('code 1（我们自己中止的）不算失败', async () => {
    await playerCore.getState().playSongs([song(1)], 0, null)
    media.error = { code: 1 }
    media.emit('error')

    expect(playerCore.getState().status).toBe('正在获取音源…')
    expect(playerCore.getState().error).toBeNull()
  })

  it('当前地址上的真错误 → 进入换源，并把状态摆在播放条上', async () => {
    await playerCore.getState().playSongs([song(1)], 0, null)
    media.error = { code: 4 }
    media.emit('error')

    expect(playerCore.getState().status).toBe('播放失败，正在切换第 2 个音源…')
    expect(playerCore.getState().buffering).toBe(true)
    expect(playerCore.getState().error).toBeNull()
  })
})

describe('换源链真的落到 audio 上', () => {
  it('退避结束后重新要地址（retry=1，绕开浏览器缓存复用）', async () => {
    await playerCore.getState().playSongs([song(1)], 0, null)
    media.error = { code: 4 }
    media.emit('error')

    // 第一次换源的退避是 2s（见 playback-policy）
    await vi.advanceTimersByTimeAsync(1_999)
    expect(media.src).toBe('http://srv/api/v1/songs/1/play?access_token=tk')

    await vi.advanceTimersByTimeAsync(1)
    expect(media.src).toBe('http://srv/api/v1/songs/1/play?access_token=tk&retry=1')
  })

  it('换源退避期间浏览器补的 pause 不把「正在切换」收掉', async () => {
    await playerCore.getState().playSongs([song(1)], 0, null)
    media.emit('playing')
    media.error = { code: 4 }
    media.emit('error')

    // hls.js 的 destroy / 换 src 都会补一个 pause
    media.paused = true
    media.emit('pause')

    expect(playerCore.getState().status).toBe('播放失败，正在切换第 2 个音源…')
    expect(playerCore.getState().buffering).toBe(true)
    expect(playerCore.getState().playing).toBe(false)
  })

  it('play() 被拒（真失败）也走同一条换源链', async () => {
    media.playImpl = () => Promise.reject(new Error('NotSupportedError: no source'))
    await playerCore.getState().playSongs([song(1)], 0, null)

    expect(playerCore.getState().status).toBe('播放失败，正在切换第 2 个音源…')
  })

  it('play() 被 NotAllowed 拒绝：不换源，给出可操作的提示', async () => {
    media.playImpl = () => Promise.reject(new Error('NotAllowedError: play() failed'))
    await playerCore.getState().playSongs([song(1)], 0, null)

    expect(playerCore.getState().error).toBe('浏览器阻止了自动播放，请点一下播放按钮')
    expect(playerCore.getState().status).toBeNull()
  })
})

describe('切歌竞态', () => {
  it('旧的那次 play() 迟到成功时，不再记账、也不覆盖新歌', async () => {
    // 用对象装 resolve：TS 对「在回调里赋值的 let」会误窄化成 null
    const gate: { resolve?: () => void } = {}
    media.playImpl = () =>
      new Promise<void>((resolve) => {
        gate.resolve = resolve
      })
    const first = playerCore.getState().playSongs([song(1)], 0, null)
    await flush()

    // 用户没等它出声就点了另一首
    media.playImpl = () => Promise.resolve()
    await playerCore.getState().playSongs([song(2)], 0, null)
    const currentSrc = media.src

    gate.resolve?.()
    await first
    await flush()

    expect(media.src).toBe(currentSrc)
    expect(playerCore.getState().currentSong()?.id).toBe(2)
    // 旧的那一次不该被当成一次真正播过的收听（只在第 2 首上记一次账）
    const playedIds = vi.mocked(reportPlayed).mock.calls.map((call) => call[1])
    expect(playedIds).toEqual([2])
  })
})

describe('播放结束 / 暂停 / 清空队列', () => {
  it('ended 推进到下一首并重新挂 src', async () => {
    await playerCore.getState().playSongs([song(1), song(2)], 0, null)
    media.emit('playing')

    media.emit('ended')
    await flush()

    expect(playerCore.getState().currentSong()?.id).toBe(2)
    expect(media.src).toBe('http://srv/api/v1/songs/2/play?access_token=tk')
  })

  it('「自动播放下一首」关掉后，一首放完停在末尾、不跳下一首', async () => {
    settingsStub.uiSettings.autoNext = false
    await playerCore.getState().playSongs([song(1), song(2)], 0, null)
    media.emit('playing')
    media.currentTime = media.duration || 200
    const src = media.src

    media.emit('ended')
    await flush()

    expect(playerCore.getState().currentSong()?.id).toBe(1)
    expect(playerCore.getState().playing).toBe(false)
    expect(playerCore.getState().status).toBeNull()
    expect(media.src).toBe(src)
  })

  it('pause 事件收掉加载态，并把「没在放」同步给托盘', async () => {
    await playerCore.getState().playSongs([song(1)], 0, null)
    media.emit('playing')

    media.paused = true
    media.emit('pause')

    expect(playerCore.getState().playing).toBe(false)
    expect(playerCore.getState().buffering).toBe(false)
    expect(playerCore.getState().status).toBeNull()
    expect(trayUpdate).toHaveBeenCalled()
  })

  it('清空队列把源摘掉、状态归零', async () => {
    await playerCore.getState().playSongs([song(1)], 0, { type: 'playlist', key: '3' })
    media.emit('playing')

    playerCore.getState().clearQueue()

    expect(media.src).toBe('')
    expect(playerCore.getState().cursor).toBe(-1)
    expect(playerCore.getState().playing).toBe(false)
    expect(playerCore.getState().currentSong()).toBeNull()
    expect(playerCore.getState().context).toBeNull()
  })

  it('删掉正在播的最后一首后清掉播放上下文', async () => {
    await playerCore.getState().playSongs([song(1)], 0, { type: 'playlist', key: '3' })
    media.emit('playing')

    playerCore.getState().removeFromQueue([0])

    expect(playerCore.getState().cursor).toBe(-1)
    expect(playerCore.getState().playing).toBe(false)
    expect(playerCore.getState().context).toBeNull()
  })

  it('音量钳在 0–1 并落到元素上', async () => {
    playerCore.getState().setVolume(2)
    expect(media.volume).toBe(1)

    playerCore.getState().setVolume(-1)
    expect(media.volume).toBe(0)
    expect(playerCore.getState().volume).toBe(0)
  })
})

describe('会话恢复：把一份队列摆回去', () => {
  it('restoreQueue 摆好队列与游标，但不出声、也不进加载态', () => {
    playerCore.getState().restoreQueue([song(1), song(2), song(3)], 1, { type: 'album', key: '9' })

    const state = playerCore.getState()
    expect(state.queue.map((s) => s.id)).toEqual([1, 2, 3])
    expect(state.cursor).toBe(1)
    expect(state.currentSong()?.id).toBe(2)
    expect(state.playing).toBe(false)
    expect(state.buffering).toBe(false)
    expect(state.context).toEqual({ type: 'album', key: '9' })
    // 预载：普通歌曲把 src 挂上（点播放不必再要一次地址）
    expect(media.src).toBe('http://srv/api/v1/songs/2/play?access_token=tk')
  })

  it('游标 -1：队列照摆，但不凭空选中第一首', () => {
    playerCore.getState().restoreQueue([song(1), song(2)], -1, null)

    const state = playerCore.getState()
    expect(state.queue).toHaveLength(2)
    expect(state.cursor).toBe(-1)
    expect(state.currentSong()).toBeNull()
    // 没有当前曲就不预载任何东西
    expect(media.src).toBe('')
  })

  it('游标按 id 重定位：中间一首取不回来时仍停在原来那一首', async () => {
    settingsStub.lastQueue = [11, 12, 13]
    settingsStub.lastQueueIndex = 2 // 上次停在第三首
    queueSongs.map.set(11, song(11))
    queueSongs.missing.add(12) // 中间这首被删了
    queueSongs.map.set(13, song(13))

    await playerCore.getState().restoreLastQueue()

    const state = playerCore.getState()
    expect(state.queue.map((s) => s.id)).toEqual([11, 13])
    expect(state.currentSong()?.id).toBe(13)
    expect(media.src).toBe('http://srv/api/v1/songs/13/play?access_token=tk')
  })

  it('落盘游标为 -1 时只恢复队列，不把第一首当成「在听的那首」', async () => {
    settingsStub.lastQueue = [21, 22]
    settingsStub.lastQueueIndex = -1
    queueSongs.map.set(21, song(21))
    queueSongs.map.set(22, song(22))

    await playerCore.getState().restoreLastQueue()

    const state = playerCore.getState()
    expect(state.queue.map((s) => s.id)).toEqual([21, 22])
    expect(state.cursor).toBe(-1)
    expect(state.currentSong()).toBeNull()
  })

  it('一首都取不回来时保持原状（不把空队列写进界面）', async () => {
    settingsStub.lastQueue = [31, 32]
    settingsStub.lastQueueIndex = 0
    queueSongs.missing.add(31)
    queueSongs.missing.add(32)

    await playerCore.getState().restoreLastQueue()

    expect(playerCore.getState().queue).toHaveLength(0)
    expect(playerCore.getState().currentSong()).toBeNull()
  })
})

describe('播放进度记忆', () => {
  /** 队列里只有 41 这一首，且上次停在 lastPosition 处 */
  async function restoreAt(lastPosition: number): Promise<void> {
    settingsStub.lastQueue = [41]
    settingsStub.lastQueueIndex = 0
    settingsStub.lastPosition = lastPosition
    settingsStub.lastPositionSongId = 41
    queueSongs.map.set(41, song(41))
    await playerCore.getState().restoreLastQueue()
  }

  it('恢复到落盘的位置，但仍然暂停、不出声', async () => {
    await restoreAt(61.5)

    expect(media.currentTime).toBe(61.5)
    expect(playerCore.getState().currentTime).toBe(61.5)
    expect(playerCore.getState().playing).toBe(false)
    expect(media.paused).toBe(true)
  })

  it('「记忆播放进度」关掉时不恢复位置', async () => {
    settingsStub.uiSettings.rememberProgress = false
    await restoreAt(61.5)

    expect(media.currentTime).toBe(0)
    expect(playerCore.getState().currentTime).toBe(0)
  })

  it('记录的是另一首歌的位置时不予采纳', async () => {
    settingsStub.lastQueue = [41]
    settingsStub.lastQueueIndex = 0
    settingsStub.lastPosition = 61.5
    settingsStub.lastPositionSongId = 99 // 记录属于另一首
    queueSongs.map.set(41, song(41))

    await playerCore.getState().restoreLastQueue()

    expect(media.currentTime).toBe(0)
  })

  it('离末尾不足 5 秒的位置按 0 处理（一按播放就结束不叫恢复）', async () => {
    // song() 的时长是 200s
    await restoreAt(197)

    expect(media.currentTime).toBe(0)
    expect(playerCore.getState().currentTime).toBe(0)
  })

  it('恢复后点播放：从落盘的位置起播，不回到 0', async () => {
    await restoreAt(61.5)
    // 真实浏览器换 src 之后 currentTime 会归零，这里手动模拟那一步
    media.currentTime = 0

    await playerCore.getState().toggle()

    expect(media.currentTime).toBe(61.5)
    expect(media.paused).toBe(false)
  })

  it('播放中按 5 秒一跳落盘（不按 timeupdate 的帧写）', async () => {
    await playerCore.getState().playSongs([song(5)], 0, null)
    await vi.advanceTimersByTimeAsync(1_500)
    patchSpy.mockClear()

    media.currentTime = 42
    media.emit('timeupdate')
    await vi.advanceTimersByTimeAsync(4_999)
    expect(patchSpy).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(patchSpy).toHaveBeenCalledWith({ lastPosition: 42, lastPositionSongId: 5 })
  })

  it('暂停时立刻落盘（不等那 5 秒）', async () => {
    await playerCore.getState().playSongs([song(6)], 0, null)
    media.emit('playing')
    media.currentTime = 33
    media.emit('timeupdate')
    patchSpy.mockClear()

    media.paused = true
    media.emit('pause')

    expect(patchSpy).toHaveBeenCalledWith({ lastPosition: 33, lastPositionSongId: 6 })
  })
})

describe('落盘节奏', () => {
  it('只改播放进度时不写队列（原先每 1.5s 重写一次整份配置）', async () => {
    await playerCore.getState().playSongs([song(1), song(2)], 0, null)
    // 起播本身会带来一次队列变化，先让它落地
    await vi.advanceTimersByTimeAsync(1_500)
    patchSpy.mockClear()

    // timeupdate 每秒四次地改 currentTime —— 这正是原先写盘风暴的来源
    for (let at = 1; at <= 12; at += 1) {
      media.currentTime = at
      media.emit('timeupdate')
    }
    await vi.advanceTimersByTimeAsync(10_000)

    const queueWrites = patchSpy.mock.calls.filter(
      (call) => 'lastQueue' in (call[0] as Record<string, unknown>)
    )
    expect(queueWrites).toHaveLength(0)
    // 进度照常（5 秒一跳），与队列那份互不打扰
    expect(patchSpy).toHaveBeenCalledWith({ lastPosition: 12, lastPositionSongId: 1 })
  })

  it('队列变了才写，写的是队列三件套（1500ms 合并）', async () => {
    await playerCore.getState().playSongs([song(1), song(2)], 1, null)
    // 起播会顺手记一条「最近播放」，那不属于这里要验的落盘
    patchSpy.mockClear()

    await vi.advanceTimersByTimeAsync(1_499)
    expect(patchSpy).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(patchSpy).toHaveBeenCalledWith({
      lastQueue: [1, 2],
      lastQueueIndex: 1,
      lastQueueContext: null
    })
  })

  it('免登录时按路径落盘本机文件队列（重启后能按路径重建）', async () => {
    authStub.status = 'guest'
    const a = song(-101, { type: 'local', file_path: '/music/a.flac' })
    const b = song(-102, { type: 'local', file_path: '/music/b.flac' })
    await playerCore.getState().playSongs([a, b], 1, null)
    patchSpy.mockClear()

    await vi.advanceTimersByTimeAsync(1_500)

    expect(patchSpy).toHaveBeenCalledWith({
      lastLocalQueue: ['/music/a.flac', '/music/b.flac'],
      lastLocalQueueIndex: 1
    })
  })

  it('已登录但整队都是本机文件：只记本地那一份，不动在线队列', async () => {
    const local = song(-103, { type: 'local', file_path: '/music/c.flac' })
    await playerCore.getState().playSongs([local], 0, null)
    patchSpy.mockClear()

    await vi.advanceTimersByTimeAsync(1_500)

    const writes = patchSpy.mock.calls.map((call) => call[0] as Record<string, unknown>)
    expect(writes).toEqual([{ lastLocalQueue: ['/music/c.flac'], lastLocalQueueIndex: 0 }])
  })

  it('flushSessionState 把队列与音量合成一次 patch（退出握手用）', async () => {
    await playerCore.getState().playSongs([song(3)], 0, null)
    patchSpy.mockClear()

    await flushSessionState()

    expect(patchSpy).toHaveBeenCalledTimes(1)
    expect(patchSpy).toHaveBeenCalledWith(
      expect.objectContaining({ lastQueue: [3], lastQueueIndex: 0, volume: 0.8 })
    )
    // 挂着的 1500ms 定时器已经被撤掉，不会再补一次
    await vi.advanceTimersByTimeAsync(5_000)
    expect(patchSpy).toHaveBeenCalledTimes(1)
  })
})
