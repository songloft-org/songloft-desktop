/**
 * `state/remotePlayer` —— 迷你窗（跟随者）那一份镜像：**动作变成遥控命令**，
 * **快照贴进 store**。这一层错了的症状很轻（按了没反应 / 显示的是上一首），
 * 但排查起来要跨窗口，所以值得被几条断言钉住。
 *
 * ★ 依赖的三个 store 全部打桩：它们各自拖着会话、主题色与 `<html>` 写入，
 *   与这层要验的东西无关（真 store 会把 DOM 一并拖进来）。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MiniCommand, MiniPlayerSnapshot } from '@shared/ipc'
import type { ParsedLyric } from '@shared/lyric'
import type { Song } from '@shared/types'

const { command, state } = vi.hoisted(() => ({
  command: vi.fn(async (_command: MiniCommand) => undefined),
  state: {
    settings: { volume: 0.5, playMode: 'loop' as const },
    coverAccent: null as string | null,
    /** 主题色被写了几次、写了什么（断言「没变就不写」） */
    accents: [] as (string | null)[],
    favorite: false,
    favorites: [] as boolean[],
    mirroredMedia: null as { baseUrl: string; accessToken: string } | null,
    medias: [] as { baseUrl: string; accessToken: string }[]
  }
}))

vi.mock('./useSettings', () => ({
  useSettings: {
    getState: () => ({
      settings: state.settings,
      coverAccent: state.coverAccent,
      setCoverAccent: (hex: string | null) => {
        state.coverAccent = hex
        state.accents.push(hex)
      }
    })
  }
}))

vi.mock('./useMiniView', () => ({
  useMiniView: {
    getState: () => ({
      setFavorite: (value: boolean) => {
        state.favorite = value
        state.favorites.push(value)
      }
    })
  }
}))

vi.mock('./useAuth', () => ({
  useAuth: {
    getState: () => ({
      mirroredMedia: state.mirroredMedia,
      setMirroredMedia: (media: { baseUrl: string; accessToken: string }) => {
        state.mirroredMedia = media
        state.medias.push(media)
      }
    })
  }
}))

// 放在三条 vi.mock 之后：它们会被提升到模块顶部，这里的顺序只是读起来对应
import { applyMiniSnapshot, remotePlayer } from './remotePlayer'

const EMPTY_LYRIC: ParsedLyric = { lines: [], synced: false, meta: {}, offset: 0 }

function song(id: number): Song {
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
    updated_at: ''
  }
}

function snapshot(
  light: Partial<MiniPlayerSnapshot['light']> = {},
  heavy: Partial<MiniPlayerSnapshot['heavy']> = {}
): MiniPlayerSnapshot {
  return {
    light: {
      cursor: 0,
      playing: true,
      position: 12,
      duration: 200,
      volume: 0.6,
      muted: false,
      playMode: 'loop',
      favorite: true,
      accent: '#112233',
      status: null,
      error: null,
      ...light
    },
    heavy: {
      queue: [song(1), song(2)],
      order: [0, 1],
      lyrics: EMPTY_LYRIC,
      lyricsLoading: false,
      lyricFailed: false,
      media: { baseUrl: 'http://srv', accessToken: 'tk' },
      ...heavy
    }
  }
}

/** 取到最近一条遥控命令 */
const lastCommand = (): MiniCommand => command.mock.calls.at(-1)?.[0] as MiniCommand

beforeEach(() => {
  command.mockClear()
  state.accents.length = 0
  state.favorites.length = 0
  state.medias.length = 0
  state.coverAccent = null
  state.favorite = false
  state.mirroredMedia = null
  Object.defineProperty(globalThis, 'window', {
    value: { songloft: { mini: { command, onState: () => () => undefined } } },
    configurable: true,
    writable: true
  })
  // 每个用例从「什么都没推过来」开始
  remotePlayer.setState({
    queue: [],
    order: [],
    cursor: -1,
    playing: false,
    currentTime: 0,
    duration: 0,
    volume: state.settings.volume,
    muted: false,
    playMode: state.settings.playMode,
    lyrics: EMPTY_LYRIC,
    status: null,
    error: null
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('动作 → 遥控命令', () => {
  it('播放控制各自发一条命令，参数原样带过去', async () => {
    const player = remotePlayer.getState()

    await player.toggle()
    expect(lastCommand()).toEqual({ kind: 'toggle' })

    player.pause()
    expect(lastCommand()).toEqual({ kind: 'pause' })

    await player.next()
    expect(lastCommand()).toEqual({ kind: 'next', auto: false })

    await player.next(true)
    expect(lastCommand()).toEqual({ kind: 'next', auto: true })

    await player.previous()
    expect(lastCommand()).toEqual({ kind: 'previous' })

    player.seek(42.5)
    expect(lastCommand()).toEqual({ kind: 'seek', seconds: 42.5 })

    player.seekBy(-5)
    expect(lastCommand()).toEqual({ kind: 'seek-by', delta: -5 })

    player.toggleMute()
    expect(lastCommand()).toEqual({ kind: 'toggle-mute' })

    player.cyclePlayMode()
    expect(lastCommand()).toEqual({ kind: 'cycle-play-mode' })

    await player.jumpTo(3)
    expect(lastCommand()).toEqual({ kind: 'jump-to', index: 3 })

    player.removeFromQueue([1, 2])
    expect(lastCommand()).toEqual({ kind: 'remove-from-queue', indexes: [1, 2] })

    player.moveInQueue(0, 2)
    expect(lastCommand()).toEqual({ kind: 'move-in-queue', from: 0, to: 2 })

    player.clearQueue()
    expect(lastCommand()).toEqual({ kind: 'clear-queue' })

    await player.reloadLyrics()
    expect(lastCommand()).toEqual({ kind: 'reload-lyrics' })

    expect(command).toHaveBeenCalledTimes(14)
  })

  it('音量本地先落一步（拖动要跟手）并钳在 0–1', () => {
    const player = remotePlayer.getState()

    player.setVolume(0.7)
    expect(remotePlayer.getState().volume).toBe(0.7)
    expect(lastCommand()).toEqual({ kind: 'set-volume', volume: 0.7 })

    player.setVolume(2)
    expect(remotePlayer.getState().volume).toBe(1)

    player.setVolume(-1)
    expect(remotePlayer.getState().volume).toBe(0)
    expect(lastCommand()).toEqual({ kind: 'set-volume', volume: 0 })
  })

  it('播放模式也先本地反映，再把命令发过去', () => {
    remotePlayer.getState().setPlayMode('random')

    expect(remotePlayer.getState().playMode).toBe('random')
    expect(lastCommand()).toEqual({ kind: 'set-play-mode', mode: 'random' })
  })

  it('flushVolume 只发命令、不动本地值', () => {
    remotePlayer.getState().flushVolume()
    expect(lastCommand()).toEqual({ kind: 'flush-volume' })
  })

  it('迷你窗里没有入口的动作只 warn 一条，不发命令', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const player = remotePlayer.getState()

    await player.playSongs([song(1)])
    await player.playSong(song(1))
    player.addToQueue([song(1)])
    await player.setActiveTrack(1)
    await player.restoreLastQueue()
    await player.refreshCurrentSong()

    expect(command).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledTimes(6)
  })
})

describe('applyMiniSnapshot：把宿主那一份贴进来', () => {
  it('重的那半与轻的那半各就各位', () => {
    applyMiniSnapshot(snapshot({ status: '缓冲中…', error: null }))

    const player = remotePlayer.getState()
    expect(player.queue.map((item) => item.id)).toEqual([1, 2])
    expect(player.cursor).toBe(0)
    expect(player.currentSong()?.id).toBe(1)
    expect(player.playing).toBe(true)
    expect(player.currentTime).toBe(12)
    expect(player.duration).toBe(200)
    expect(player.volume).toBe(0.6)
    expect(player.playMode).toBe('loop')
    // 状态行是主窗口写的措辞，迷你窗照抄
    expect(player.status).toBe('缓冲中…')
  })

  it('收藏与主题色、令牌上下文都跟着快照走', () => {
    applyMiniSnapshot(snapshot())

    expect(state.favorites).toEqual([true])
    expect(state.accents).toEqual(['#112233'])
    expect(state.medias).toEqual([{ baseUrl: 'http://srv', accessToken: 'tk' }])
  })

  /*
   * 快照是每秒四次推过来的：主题色会写 `<html>` 上一整套 CSS 变量，令牌上下文会触发
   * 认证 store 的写入 —— 没变就不能再写一遍，否则迷你窗每秒白烧四次重算。
   */
  it('值没变的快照不重复写主题色与令牌上下文', () => {
    applyMiniSnapshot(snapshot())
    applyMiniSnapshot(snapshot())

    expect(state.accents).toHaveLength(1)
    expect(state.medias).toHaveLength(1)
  })

  it('值变了才写', () => {
    applyMiniSnapshot(snapshot())
    applyMiniSnapshot(
      snapshot({ accent: '#445566' }, { media: { baseUrl: 'http://b', accessToken: 'x' } })
    )

    expect(state.accents).toEqual(['#112233', '#445566'])
    expect(state.medias).toHaveLength(2)
  })

  it('游标还没开始播时没有当前曲', () => {
    applyMiniSnapshot(snapshot({ cursor: -1 }))

    expect(remotePlayer.getState().currentSong()).toBeNull()
  })
})
