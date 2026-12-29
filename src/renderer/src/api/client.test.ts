/**
 * ApiClient 的 401 口径单测。
 *
 * 钉住一条：**没带 token 的 401 不是「会话失效」**。
 *
 * 起因是一个真实故障：启动时 client 已经建好、token 还没装上（bootstrap 里夹着
 * applyServerTlsPolicy），设置页那批 `/settings/*` 请求全是裸请求，一律 401 ——
 * 而当时的实现无条件走 onAuthLost，把落盘的凭据删了，下一次启动就变成未登录。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiClient, ApiError, type TokenPair } from './client'

const BASE = 'http://localhost:58091'

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function tokens(accessToken: string): TokenPair {
  return { accessToken, refreshToken: `refresh-${accessToken}`, expiresIn: 3600 }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ApiClient 的 401 处理', () => {
  it('没带 token 的 401 只算「没登录」：不刷新、不判会话失效', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url))
        return jsonResponse(401, { error: 'unauthorized' })
      })
    )
    const onAuthLost = vi.fn()
    const client = new ApiClient(BASE, { onTokens: vi.fn(), onAuthLost })

    await expect(client.request('/settings/log-level')).rejects.toBeInstanceOf(ApiError)

    // 连刷新都不该试（本来就没有 refresh token），更不能判掉线
    expect(urls).toEqual([`${BASE}/api/v1/settings/log-level`])
    expect(onAuthLost).not.toHaveBeenCalled()
  })

  it('带了 token 却 401 且刷新失败 → 判会话失效', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: 'unauthorized' }))
    )
    const onAuthLost = vi.fn()
    const client = new ApiClient(BASE, { onTokens: vi.fn(), onAuthLost })
    client.setTokens(tokens('stale'))

    await expect(client.request('/settings/log-level')).rejects.toBeInstanceOf(ApiError)

    expect(onAuthLost).toHaveBeenCalledTimes(1)
  })

  it('带了 token 且刷新成功 → 重放原请求，不判会话失效', async () => {
    let hits = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/auth/refresh')) {
          return jsonResponse(200, { access_token: 'fresh', refresh_token: 'r2', expires_in: 3600 })
        }
        hits += 1
        return hits === 1 ? jsonResponse(401) : jsonResponse(200, { level: 'info' })
      })
    )
    const onAuthLost = vi.fn()
    const onTokens = vi.fn()
    const client = new ApiClient(BASE, { onTokens, onAuthLost })
    client.setTokens(tokens('stale'))

    await expect(client.request('/settings/log-level')).resolves.toEqual({ level: 'info' })

    expect(onAuthLost).not.toHaveBeenCalled()
    // 刷新回来的那一对原样落进 client 并通知出去（落盘凭据靠这条回调）
    expect(onTokens).toHaveBeenCalledWith({
      accessToken: 'fresh',
      refreshToken: 'r2',
      expiresIn: 3600
    })
    expect(client.getAccessToken()).toBe('fresh')
  })
})

describe('查询参数序列化', () => {
  it('空串要保留（after= 是游标第一页），undefined / null 才省略', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url))
        return jsonResponse(200, {})
      })
    )
    const client = new ApiClient(BASE, { onTokens: vi.fn(), onAuthLost: vi.fn() })

    await client.request('/songs', {
      query: { after: '', include_total: 'true', keyword: undefined, album: null, limit: 30 }
    })

    const url = new URL(urls[0])
    // 游标第一页靠这个空 after 成立：吞掉它整份分页会退回偏移模式、误判到底
    expect(url.searchParams.has('after')).toBe(true)
    expect(url.searchParams.get('after')).toBe('')
    expect(url.searchParams.get('include_total')).toBe('true')
    expect(url.searchParams.get('limit')).toBe('30')
    expect(url.searchParams.has('keyword')).toBe(false)
    expect(url.searchParams.has('album')).toBe(false)
  })
})
