import { describe, expect, it } from 'vitest'

import type { Song } from '@shared/types'

import {
  classifyPlayRejection,
  decideAfterFailure,
  describeMediaError,
  isCurrentSourceError,
  loadingText,
  MAX_CONSECUTIVE_FAILURES,
  maxAttemptsFor,
  sourceSwitchBackoffFor,
  sourceTimeoutFor
} from './playback-policy'

type Subject = Pick<Song, 'type'>

const net: Subject = { type: 'remote' }
const local: Subject = { type: 'local' }

describe('maxAttemptsFor', () => {
  it('网络源首次 + 3 次换源；本地文件只再试一次', () => {
    expect(maxAttemptsFor(net)).toBe(4)
    expect(maxAttemptsFor(local)).toBe(2)
  })
})

describe('sourceTimeoutFor', () => {
  it('首次 12s、换源 8s（慢插件解析要时间）', () => {
    expect(sourceTimeoutFor(net, 0)).toBe(12_000)
    expect(sourceTimeoutFor(net, 1)).toBe(8_000)
    expect(sourceTimeoutFor(net, 3)).toBe(8_000)
  })

  it('本地文件一律 5s（IO 抖动而已）', () => {
    expect(sourceTimeoutFor(local, 0)).toBe(5_000)
    expect(sourceTimeoutFor(local, 1)).toBe(5_000)
  })
})

describe('sourceSwitchBackoffFor', () => {
  it('网络源递增 2s → 4s → 6s，超出档位钳到最长', () => {
    expect(sourceSwitchBackoffFor(net, 1)).toBe(2_000)
    expect(sourceSwitchBackoffFor(net, 2)).toBe(4_000)
    expect(sourceSwitchBackoffFor(net, 3)).toBe(6_000)
    expect(sourceSwitchBackoffFor(net, 9)).toBe(6_000)
  })

  it('本地文件固定 0.5s', () => {
    expect(sourceSwitchBackoffFor(local, 1)).toBe(500)
  })
})

describe('loadingText', () => {
  it('首次不判死，只说在做什么', () => {
    expect(loadingText(net, 0)).toBe('正在获取音源…')
    expect(loadingText(local, 0)).toBe('正在读取音频文件…')
  })

  it('换源时说的是「第 N 个」，N 从 2 起（首次已经是第 1 个）', () => {
    expect(loadingText(net, 1)).toBe('播放失败，正在切换第 2 个音源…')
    expect(loadingText(net, 3)).toBe('播放失败，正在切换第 4 个音源…')
  })

  it('本地文件没有「音源」可切，措辞里不出现切换', () => {
    expect(loadingText(local, 1)).toBe('播放失败，正在重试…')
  })
})

describe('describeMediaError', () => {
  it('按 MediaError.code 给短话', () => {
    expect(describeMediaError(2)).toBe('网络中断')
    expect(describeMediaError(3)).toBe('音频无法解码')
    expect(describeMediaError(4)).toBe('源不可用或无法解码')
    expect(describeMediaError(undefined)).toBe('资源加载失败')
  })
})

describe('classifyPlayRejection', () => {
  it('NotAllowed 是程序问题，不换源', () => {
    expect(classifyPlayRejection('NotAllowedError: play() failed')).toBe('not-allowed')
  })

  it('Abort / interrupted 是新的加载打断了它，不算失败', () => {
    expect(classifyPlayRejection('AbortError: play() request was aborted')).toBe('aborted')
    expect(classifyPlayRejection('The play() request was interrupted by a new load')).toBe(
      'aborted'
    )
  })

  it('其余才是「这个音源不行」', () => {
    expect(classifyPlayRejection('NotSupportedError: no supported source')).toBe('failed')
  })
})

describe('isCurrentSourceError', () => {
  it('迟到的那笔：src 已经不是期望的那个 → 不认', () => {
    expect(
      isCurrentSourceError({
        code: 4,
        expectedSrc: 'https://a/2.mp3',
        actualSrc: 'https://a/1.mp3',
        hlsActive: false
      })
    ).toBe(false)
  })

  it('HLS 通道下 src 是 blob:，比不了也就不比 → 认', () => {
    expect(
      isCurrentSourceError({
        code: 4,
        expectedSrc: 'https://a/1.m3u8',
        actualSrc: 'blob:file:///x',
        hlsActive: true
      })
    ).toBe(true)
  })

  it('还没挂地址（expectedSrc 为空）时不设闸门', () => {
    expect(
      isCurrentSourceError({ code: 4, expectedSrc: '', actualSrc: 'blob:x', hlsActive: false })
    ).toBe(true)
  })

  it('code 1 是我们自己中止的，不算源坏了', () => {
    expect(
      isCurrentSourceError({
        code: 1,
        expectedSrc: 'https://a/1.mp3',
        actualSrc: 'https://a/1.mp3',
        hlsActive: false
      })
    ).toBe(false)
  })

  it('地址一致且不是 code 1 → 认', () => {
    expect(
      isCurrentSourceError({
        code: 3,
        expectedSrc: 'https://a/1.mp3',
        actualSrc: 'https://a/1.mp3',
        hlsActive: false
      })
    ).toBe(true)
  })
})

describe('decideAfterFailure', () => {
  it('没切满就换源，计数不动', () => {
    expect(decideAfterFailure(net, 0, 0)).toEqual({
      action: 'switch',
      nextAttempt: 1,
      consecutiveFailures: 0
    })
    expect(decideAfterFailure(net, 2, 2)).toEqual({
      action: 'switch',
      nextAttempt: 3,
      consecutiveFailures: 2
    })
  })

  it('切满（第 3 次之后）这一首判死，连续失败 +1', () => {
    expect(decideAfterFailure(net, 3, 0)).toEqual({
      action: 'give-up',
      nextAttempt: 4,
      consecutiveFailures: 1
    })
  })

  it('连续第 3 首切满 → 终止播放，不再往下跳', () => {
    const decision = decideAfterFailure(net, 3, MAX_CONSECUTIVE_FAILURES - 1)
    expect(decision.action).toBe('stop')
    expect(decision.consecutiveFailures).toBe(MAX_CONSECUTIVE_FAILURES)
  })

  it('本地文件只试两次：第一次失败就换一次，第二次判死', () => {
    expect(decideAfterFailure(local, 0, 0).action).toBe('switch')
    expect(decideAfterFailure(local, 1, 0).action).toBe('give-up')
  })
})
