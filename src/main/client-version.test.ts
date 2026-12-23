/**
 * 客户端版本头的单测。
 *
 * 钉住两条：只有后端 `/api/v1/` 请求才加头（不把版本泄露给第三方 CDN）；
 * 预检 OPTIONS 不动（避免给 CORS 预检添任何变量）。
 */

import { describe, expect, it, vi } from 'vitest'

type Listener = (details: unknown, callback: (response: unknown) => void) => void

const listeners: Listener[] = []

vi.mock('electron', () => ({
  app: { getVersion: () => '2.0.9' },
  session: {
    defaultSession: {
      webRequest: {
        onBeforeSendHeaders: (listener: Listener) => {
          listeners.push(listener)
        }
      }
    }
  }
}))

import { CLIENT_VERSION_HEADER, installClientVersionHeader, isServerApiUrl } from './client-version'

describe('isServerApiUrl', () => {
  it('只认 http(s) 的 /api/v1/ 路径', () => {
    expect(isServerApiUrl('http://localhost:58091/api/v1/version')).toBe(true)
    expect(isServerApiUrl('https://example.com/songloft/api/v1/songs/1/play')).toBe(true)
    expect(isServerApiUrl('https://cdn.example.com/cover.jpg')).toBe(false)
    expect(isServerApiUrl('file:///opt/app/out/renderer/index.html')).toBe(false)
    expect(isServerApiUrl('not a url')).toBe(false)
  })
})

describe('installClientVersionHeader', () => {
  it('给 API 请求加上真实客户端版本，跳过预检与第三方地址', () => {
    listeners.length = 0
    installClientVersionHeader()
    const listener = listeners[0]
    expect(listener).toBeDefined()

    const send = (url: string, method = 'GET') => {
      let seen: unknown = null
      listener?.({ url, method, requestHeaders: { Accept: 'application/json' } }, (response) => {
        seen = response
      })
      return seen as { requestHeaders: Record<string, string> }
    }

    expect(send('http://localhost:58091/api/v1/songs').requestHeaders).toEqual({
      Accept: 'application/json',
      [CLIENT_VERSION_HEADER]: '2.0.9'
    })
    expect(send('https://cdn.example.com/cover.jpg').requestHeaders).toEqual({
      Accept: 'application/json'
    })
    expect(send('http://localhost:58091/api/v1/songs', 'OPTIONS').requestHeaders).toEqual({
      Accept: 'application/json'
    })
  })
})
