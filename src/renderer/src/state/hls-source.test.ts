/**
 * `state/hls-source`：地址判定 + **HlsChannel 与媒体元素的交接**。
 *
 * ★ 后半段用假的 `hls.js`（见下面 `vi.mock`）：这条通道要验的是「谁挂到 audio 上、
 *   loadSource 拿到哪条地址、fatal 之后有没有真的摘掉」，不是 hls.js 自己的解码。
 *   真实 MSE 与网络属于 e2e / 手工验证（见 AGENTS.md §7）。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { relayUrlFor } from '@shared/hls-relay'

import { hlsChannel, isHlsUrl, supportsHls } from './hls-source'

/*
 * 假 hls.js：只保留这道通道用到的表面 —— 构造、Events.ERROR、on / attachMedia /
 * loadSource / destroy，外加一个 `fire()` 让用例自己派发错误。
 */
const { FakeHls } = vi.hoisted(() => {
  class FakeHls {
    static instances: FakeHls[] = []
    static supports = true
    static Events = { ERROR: 'hlsError' }
    static isSupported(): boolean {
      return FakeHls.supports
    }

    attachMedia = vi.fn()
    loadSource = vi.fn()
    destroy = vi.fn()
    private readonly handlers = new Map<string, (event: unknown, data: unknown) => void>()

    constructor(_config: unknown) {
      FakeHls.instances.push(this)
    }

    on(event: string, handler: (event: unknown, data: unknown) => void): void {
      this.handlers.set(event, handler)
    }

    /** 用例用：派发一条 hls.js 的错误 */
    fire(data: unknown): void {
      this.handlers.get('hlsError')?.({}, data)
    }
  }
  return { FakeHls }
})

vi.mock('hls.js', () => ({ default: FakeHls }))

/** 这条通道只把 audio 传给 attachMedia / hls.js，所以桩不需要任何行为 */
const audio = {} as unknown as HTMLMediaElement

/** 装上 / 摘掉 MSE：`supportsHls()` 就靠 `window.MediaSource` 判 */
function setMse(present: boolean): void {
  const target = globalThis as unknown as Record<string, unknown>
  if (present) {
    Object.defineProperty(target, 'window', {
      value: { MediaSource: function MediaSource() {} },
      configurable: true,
      writable: true
    })
  } else {
    delete target.window
  }
}

describe('isHlsUrl', () => {
  it('认后端给 HLS 电台的那条地址（带 access_token）', () => {
    expect(isHlsUrl('http://localhost:58091/api/v1/songs/7/play.m3u8?access_token=t')).toBe(true)
  })

  it('裸 m3u 播放列表也算', () => {
    expect(isHlsUrl('http://satellitepull.cnr.cn/live/wxyyzs/playlist.m3u')).toBe(true)
  })

  it('大小写不敏感', () => {
    expect(isHlsUrl('http://host/live/PLAYLIST.M3U8')).toBe(true)
  })

  it('query 与 hash 不参与判断', () => {
    expect(isHlsUrl('http://host/a.m3u8?x=1#frag')).toBe(true)
    expect(isHlsUrl('http://host/a.m3u8.txt')).toBe(false)
  })

  it('普通歌曲与本地文件不是 HLS', () => {
    expect(isHlsUrl('http://localhost:58091/api/v1/songs/7/play?access_token=t')).toBe(false)
    expect(isHlsUrl('songloft-media://local/music/a.flac')).toBe(false)
    expect(isHlsUrl('')).toBe(false)
  })
})

describe('supportsHls', () => {
  it('没有 MSE 的环境一律报不支持，让调用方走服务端转码', () => {
    expect(supportsHls()).toBe(false)
  })

  it('有 window.MediaSource 才报支持', () => {
    setMse(true)
    try {
      expect(supportsHls()).toBe(true)
    } finally {
      setMse(false)
    }
  })
})

describe('HlsChannel.load / stop', () => {
  beforeEach(() => {
    FakeHls.instances.length = 0
    FakeHls.supports = true
    setMse(true)
    hlsChannel.stop()
  })

  afterEach(() => {
    hlsChannel.stop()
    setMse(false)
  })

  it('把 audio 交给 hls.js，并按原地址 loadSource', async () => {
    const taken = await hlsChannel.load(audio, 'http://host/live.m3u8', vi.fn())

    expect(taken).toBe(true)
    expect(hlsChannel.isActive()).toBe(true)
    expect(FakeHls.instances).toHaveLength(1)
    expect(FakeHls.instances[0].attachMedia).toHaveBeenCalledWith(audio)
    expect(FakeHls.instances[0].loadSource).toHaveBeenCalledWith('http://host/live.m3u8')
  })

  it('relay 打开时第一条地址换成中继协议', async () => {
    await hlsChannel.load(audio, 'http://host/live.m3u8', vi.fn(), { relay: true })

    expect(FakeHls.instances[0].loadSource).toHaveBeenCalledWith(
      relayUrlFor('http://host/live.m3u8')
    )
  })

  it('没有 MSE 时直接说不支持，不建通道（调用方回落服务端转码）', async () => {
    setMse(false)

    expect(await hlsChannel.load(audio, 'http://host/live.m3u8', vi.fn())).toBe(false)
    expect(FakeHls.instances).toHaveLength(0)
    expect(hlsChannel.isActive()).toBe(false)
  })

  it('hls.js 自己说 isSupported() 为假时也不建通道', async () => {
    FakeHls.supports = false

    expect(await hlsChannel.load(audio, 'http://host/live.m3u8', vi.fn())).toBe(false)
    expect(FakeHls.instances).toHaveLength(0)
  })

  /*
   * 动态 import 期间通道被作废（换歌 / 清队列都会走到 `stop()`）：这一路必须**让开** ——
   * 返回 true 表示「别去设 audio.src」（所有权已经不在它手上），但不建通道、也不碰 audio。
   *
   * ★ 刻意不写成「两次 load 并发」：两条并发的动态 import 在 vitest 的 mock 解析下，
   *   第二路会落回**真模块**（实测 `HlsCtor.name === 'Hls'`，`isSupported()` 为假）——
   *   那测出来的是测试环境的行为，不是产品的。两路共用同一条 generation 判据，
   *   这一条已经把它钉住了。
   */
  it('加载期间被 stop() 顶掉：这一路让开，不建通道也不抢 audio', async () => {
    const pending = hlsChannel.load(audio, 'http://host/a.m3u8', vi.fn())
    hlsChannel.stop() // 模拟用户在这期间换了歌 / 清了队列

    expect(await pending).toBe(true)
    expect(FakeHls.instances).toHaveLength(0)
    expect(hlsChannel.isActive()).toBe(false)
  })

  it('fatal 的网络错误（拿不到状态码）归成跨域，并立刻摘掉通道', async () => {
    const onFatal = vi.fn()
    await hlsChannel.load(audio, 'http://host/live.m3u8', onFatal)

    FakeHls.instances[0].fire({ fatal: true, type: 'networkError', response: { code: 0 } })

    expect(onFatal).toHaveBeenCalledWith('cors', '跨域受限或网络不通，可开启服务端「HLS 代理」')
    expect(hlsChannel.isActive()).toBe(false)
    expect(FakeHls.instances[0].destroy).toHaveBeenCalled()
  })

  it('走中继时跨域那句话换一种说法（中继已经没有 CORS 这回事）', async () => {
    const onFatal = vi.fn()
    await hlsChannel.load(audio, 'http://host/live.m3u8', onFatal, { relay: true })

    FakeHls.instances[0].fire({ fatal: true, type: 'networkError', response: { code: 0 } })

    expect(onFatal).toHaveBeenCalledWith('cors', '取不到媒体流（网络不通或源站拒绝）')
  })

  it('mediaError 归成解码问题', async () => {
    const onFatal = vi.fn()
    await hlsChannel.load(audio, 'http://host/live.m3u8', onFatal)

    FakeHls.instances[0].fire({ fatal: true, type: 'mediaError' })

    expect(onFatal).toHaveBeenCalledWith('media', '音频无法解码')
  })

  it('非 fatal 的错误交给 hls.js 自己恢复，不打断播放', async () => {
    const onFatal = vi.fn()
    await hlsChannel.load(audio, 'http://host/live.m3u8', onFatal)

    FakeHls.instances[0].fire({ type: 'networkError', fatal: false, response: { code: 500 } })

    expect(onFatal).not.toHaveBeenCalled()
    expect(hlsChannel.isActive()).toBe(true)
  })

  it('旧实例迟到的 fatal 错误不算数', async () => {
    const onFatal = vi.fn()
    await hlsChannel.load(audio, 'http://host/a.m3u8', vi.fn())
    const stale = FakeHls.instances[0]

    await hlsChannel.load(audio, 'http://host/b.m3u8', onFatal)
    stale.fire({ fatal: true, type: 'mediaError' })

    expect(onFatal).not.toHaveBeenCalled()
    expect(hlsChannel.isActive()).toBe(true)
  })

  it('stop() 摘掉通道（hls.js 的 destroy 会连 media 上的 blob 地址一起收回）', async () => {
    await hlsChannel.load(audio, 'http://host/live.m3u8', vi.fn())
    const instance = FakeHls.instances[0]

    hlsChannel.stop()

    expect(hlsChannel.isActive()).toBe(false)
    expect(instance.destroy).toHaveBeenCalledTimes(1)
  })
})
