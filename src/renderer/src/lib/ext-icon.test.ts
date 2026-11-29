import { describe, expect, it } from 'vitest'
import { extIconSrc } from './ext-icon'
import type { ResourceContext } from './url'

const ctx: ResourceContext = { baseUrl: 'http://localhost:58091/', accessToken: 'tok en' }

describe('extIconSrc', () => {
  it('API 没给图标时返回空串，让 UI 走缺省头像', () => {
    expect(extIconSrc('', 'installed', ctx)).toBe('')
    expect(extIconSrc('   ', 'store', ctx)).toBe('')
    expect(extIconSrc(null, 'installed', ctx)).toBe('')
    expect(extIconSrc(undefined, 'store', ctx)).toBe('')
  })

  it('已装插件静态图标拼服务器地址，但不带 token', () => {
    expect(extIconSrc('/api/v1/jsplugin/miot/static/icon.png', 'installed', ctx)).toBe(
      'http://localhost:58091/api/v1/jsplugin/miot/static/icon.png'
    )
  })

  it('商店代理图标走 buildResourceUrl，补 baseUrl 与转义后的 token', () => {
    expect(extIconSrc('/api/v1/proxy?url=https%3A%2F%2Fexample.com%2Fa.png', 'store', ctx)).toBe(
      'http://localhost:58091/api/v1/proxy?url=https%3A%2F%2Fexample.com%2Fa.png&access_token=tok%20en'
    )
  })

  it('绝对外链原样返回，不加 token', () => {
    expect(extIconSrc('https://cdn.example.com/a.png', 'store', ctx)).toBe(
      'https://cdn.example.com/a.png'
    )
  })

  it('baseUrl 为空时不拼出带协议缺失的地址', () => {
    expect(
      extIconSrc('/api/v1/jsplugin/miot/static/a.png', 'installed', { ...ctx, baseUrl: '' })
    ).toBe('/api/v1/jsplugin/miot/static/a.png')
  })
})
