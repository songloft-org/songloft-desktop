import { describe, expect, it, vi } from 'vitest'

import type { Song } from '../../../shared/types'
import {
  authTokenScript,
  handlePluginHostCall,
  PLUGIN_AUTH_STORAGE_KEY,
  pluginPlayerState,
  type PluginHostContext,
  type PluginPlayerSnapshot
} from './plugin-host-bridge'

function song(id: number, title = `歌 ${id}`): Song {
  return {
    id,
    title,
    artist: `歌手 ${id}`,
    album: '专辑',
    duration: 200,
    playMode: 'loop'
  } as unknown as Song
}

function fakePlayer(overrides: Partial<PluginPlayerSnapshot> = {}) {
  const current = song(1)
  return {
    queue: [current, song(2)],
    cursor: 0,
    playing: false,
    currentTime: 12.5,
    duration: 200,
    volume: 0.8,
    playMode: 'loop' as const,
    context: null,
    currentSong: () => current,
    playSongs: vi.fn(async () => {}),
    toggle: vi.fn(async () => {}),
    pause: vi.fn(),
    next: vi.fn(async () => {}),
    previous: vi.fn(async () => {}),
    seek: vi.fn(),
    setVolume: vi.fn(),
    setPlayMode: vi.fn(),
    ...overrides
  }
}

function fakeContext(player: ReturnType<typeof fakePlayer>): PluginHostContext {
  return {
    getPlayer: () => player,
    resolveSongs: async (ids) => ids.map((id) => song(id))
  }
}

describe('pluginPlayerState', () => {
  it('按原 renderer 的字段口径出快照，时间保持秒', () => {
    expect(pluginPlayerState(fakePlayer())).toEqual({
      queue: [
        { id: 1, title: '歌 1', artist: '歌手 1', album: '专辑', duration: 200 },
        { id: 2, title: '歌 2', artist: '歌手 2', album: '专辑', duration: 200 }
      ],
      current_index: 0,
      current_song: { id: 1, title: '歌 1', artist: '歌手 1' },
      is_playing: false,
      current_time: 12.5,
      duration: 200,
      volume: 0.8,
      play_mode: 'loop',
      source_playlist_id: null
    })
  })

  it('歌单上下文给出数字 id，其他上下文给 null', () => {
    const playlist = fakePlayer({ context: { type: 'playlist', key: '42' } })
    expect(pluginPlayerState(playlist).source_playlist_id).toBe(42)
    const other = fakePlayer({ context: { type: 'artist', key: '42' } })
    expect(pluginPlayerState(other).source_playlist_id).toBeNull()
  })
})

describe('authTokenScript', () => {
  it('空 token 不注入（未登录时不该把空值盖上去）', () => {
    expect(authTokenScript('')).toBe('')
  })

  it('写到 auth-bridge 的同一个键，且 token 可原样还原', () => {
    // JWT 不会带这些字符，但注入脚本的转义不能靠「token 一定很干净」这个假设
    const token = 'eyJhbGciOi"JI\\UzI1NiJ9.line\nbreak'
    const store = new Map<string, string>()
    // 脚本就是给 guest 用的普通 JS：这里用同一个函数跑一遍，等于验证它不会语法错误
    new Function('localStorage', authTokenScript(token))({
      setItem: (key: string, value: string) => store.set(key, value)
    })
    const written = store.get(PLUGIN_AUTH_STORAGE_KEY)
    expect(written).toBe(JSON.stringify({ accessToken: token }))
    expect(JSON.parse(written ?? '{}').accessToken).toBe(token)
  })
})

describe('handlePluginHostCall', () => {
  it('host.getInfo 报平台与版本', async () => {
    const reply = await handlePluginHostCall(
      { ns: 'host', method: 'getInfo' },
      { ...fakeContext(fakePlayer()), version: '2.0.0' }
    )
    expect(reply).toEqual({
      ok: true,
      data: { version: '2.0.0', platform: 'electron', capabilities: ['player'] }
    })
  })

  it('player.getState 读当前 store 快照', async () => {
    const player = fakePlayer()
    const reply = await handlePluginHostCall(
      { ns: 'player', method: 'getState' },
      fakeContext(player)
    )
    expect(reply.ok).toBe(true)
    expect(reply.data).toMatchObject({ current_index: 0, is_playing: false })
  })

  it('播放控制按同名字段落到播放器动作', async () => {
    const player = fakePlayer({ playing: true })
    const ctx = fakeContext(player)
    await handlePluginHostCall({ ns: 'player', method: 'togglePlay' }, ctx)
    await handlePluginHostCall({ ns: 'player', method: 'pause' }, ctx)
    await handlePluginHostCall({ ns: 'player', method: 'next' }, ctx)
    await handlePluginHostCall({ ns: 'player', method: 'prev' }, ctx)
    await handlePluginHostCall({ ns: 'player', method: 'seek', params: { seconds: 30 } }, ctx)
    await handlePluginHostCall({ ns: 'player', method: 'setVolume', params: { volume: 2 } }, ctx)
    expect(player.toggle).toHaveBeenCalledOnce()
    expect(player.pause).toHaveBeenCalledOnce()
    expect(player.next).toHaveBeenCalledOnce()
    expect(player.previous).toHaveBeenCalledOnce()
    expect(player.seek).toHaveBeenCalledWith(30)
    expect(player.setVolume).toHaveBeenCalledWith(1)
  })

  it('setQueue 先按 id 取真歌曲再播；play(id) 同理', async () => {
    const player = fakePlayer()
    const resolveSongs = vi.fn(async (ids: number[]) => ids.map((id) => song(id)))
    const ctx = { ...fakeContext(player), resolveSongs }
    await handlePluginHostCall(
      { ns: 'player', method: 'setQueue', params: { ids: ['2', 3], startIndex: 1 } },
      ctx
    )
    expect(resolveSongs).toHaveBeenCalledWith([2, 3])
    expect(player.playSongs).toHaveBeenCalledWith([song(2), song(3)], 1)
    await handlePluginHostCall({ ns: 'player', method: 'play', params: { id: 7 } }, ctx)
    expect(player.playSongs).toHaveBeenLastCalledWith([song(7)], 0)
  })

  it('未知命名空间 / 方法返回 ok:false 而不是抛出去', async () => {
    const ctx = fakeContext(fakePlayer())
    expect(await handlePluginHostCall({ ns: 'plugin', method: 'apiRequest' }, ctx)).toEqual({
      ok: false,
      error: 'unknown namespace: plugin'
    })
    expect(await handlePluginHostCall({ ns: 'player', method: 'nope' }, ctx)).toEqual({
      ok: false,
      error: 'unknown player method: nope'
    })
  })

  it('老插件的 order 模式映射到桌面端 loop', async () => {
    const player = fakePlayer()
    const reply = await handlePluginHostCall(
      { ns: 'player', method: 'setPlayMode', params: { mode: 'order' } },
      fakeContext(player)
    )
    expect(reply.ok).toBe(true)
    expect(player.setPlayMode).toHaveBeenCalledWith('loop')
  })
})
