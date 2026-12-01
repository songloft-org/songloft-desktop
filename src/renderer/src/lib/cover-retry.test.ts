/**
 * 封面重试口径的单测。
 *
 * 锁四件事：
 *   1. 退避档位是 1s / 3s / 8s，用尽就返回 null（不能变成无限重试）；
 *   2. token <= 0 时地址一个字都不改（首次加载走的必须是原地址，缓存才有意义）；
 *   3. allow=false（外链 CDN / 本地文件 / 无 cover_url）时一律不加参数 ——
 *      外链可能带签名，改了 query 就是 404；
 *   4. 追加参数的分隔符按是否已有 query 判断（拼错就是给服务器发畸形路径）。
 */

import { describe, expect, it } from 'vitest'

import { COVER_RETRY_DELAYS, coverRetryDelay, withCoverRetryToken } from './cover-retry'

const RESOLVED =
  'http://localhost:58091/api/v1/playlists/5/cover?v=1764000000&access_token=tok&w=96'

describe('coverRetryDelay', () => {
  it('按档位退避，用尽后返回 null', () => {
    expect(COVER_RETRY_DELAYS).toEqual([1000, 3000, 8000])
    expect(coverRetryDelay(0)).toBe(1000)
    expect(coverRetryDelay(1)).toBe(3000)
    expect(coverRetryDelay(2)).toBe(8000)
    expect(coverRetryDelay(3)).toBeNull()
    expect(coverRetryDelay(99)).toBeNull()
  })

  it('非法 attempt 按第一次处理，不抛', () => {
    expect(coverRetryDelay(-1)).toBe(1000)
    expect(coverRetryDelay(Number.NaN)).toBe(1000)
  })
})

describe('withCoverRetryToken', () => {
  it('token 为 0 / 负数时原样返回', () => {
    expect(withCoverRetryToken(RESOLVED, 0, true)).toBe(RESOLVED)
    expect(withCoverRetryToken(RESOLVED, -3, true)).toBe(RESOLVED)
  })

  it('allow=false 时原样返回（外链 / 本地文件 / 无封面）', () => {
    expect(withCoverRetryToken(RESOLVED, 2, false)).toBe(RESOLVED)
    expect(withCoverRetryToken('https://cdn.example.com/signed/cover.jpg?sign=abc', 2, false)).toBe(
      'https://cdn.example.com/signed/cover.jpg?sign=abc'
    )
  })

  it('已有 query 时用 & 追加', () => {
    expect(withCoverRetryToken(RESOLVED, 2, true)).toBe(`${RESOLVED}&_cr=2`)
  })

  it('没有 query 时用 ? 追加', () => {
    expect(withCoverRetryToken('http://localhost:58091/api/v1/songs/5/cover', 1, true)).toBe(
      'http://localhost:58091/api/v1/songs/5/cover?_cr=1'
    )
  })

  it('data URL 原样返回（追加参数会让它失效）', () => {
    const data = 'data:image/png;base64,AAAA'
    expect(withCoverRetryToken(data, 2, true)).toBe(data)
  })

  it('空地址原样返回', () => {
    expect(withCoverRetryToken('', 2, true)).toBe('')
  })

  it('token 取整，hash 片段留在末尾', () => {
    expect(withCoverRetryToken('http://h/c.jpg#frag', 1.6, true)).toBe('http://h/c.jpg?_cr=2#frag')
  })
})
