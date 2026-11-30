import { describe, expect, it } from 'vitest'

import { isTrustedRendererUrl } from './trusted-frame'

const DEV = 'http://localhost:5273'
const PACKAGED = 'file:///opt/Songloft%20Desktop/resources/app.asar/out/renderer/index.html'

describe('isTrustedRendererUrl', () => {
  describe('打包态', () => {
    it('本应用的产物页面（主窗口与歌词窗的 hash）都放行', () => {
      for (const hash of ['', '#subtitle']) {
        expect(isTrustedRendererUrl(`${PACKAGED}${hash}`)).toBe(true)
      }
    })

    it('Windows 盘符形态也放行', () => {
      expect(
        isTrustedRendererUrl(
          'file:///C:/Program%20Files/Songloft/out/renderer/index.html?form=mini'
        )
      ).toBe(true)
    })

    it('别的页面 / 任意本地文件一律不认', () => {
      expect(isTrustedRendererUrl('file:///opt/app/out/renderer/other.html')).toBe(false)
      expect(isTrustedRendererUrl('file:///etc/passwd')).toBe(false)
      expect(isTrustedRendererUrl('file:///home/u/index.html')).toBe(false)
    })

    it('没有开发服务器时，http(s) 页面一律不认', () => {
      expect(isTrustedRendererUrl('https://example.com/')).toBe(false)
      expect(isTrustedRendererUrl('https://example.com/', null)).toBe(false)
    })
  })

  describe('开发态', () => {
    it('同源页面放行（带路径 / query / hash 都算）', () => {
      expect(isTrustedRendererUrl(`${DEV}/`, DEV)).toBe(true)
      expect(isTrustedRendererUrl(`${DEV}/?form=mini#subtitle`, DEV)).toBe(true)
    })

    it('端口不同不算自己人', () => {
      expect(isTrustedRendererUrl('http://localhost:5274/', DEV)).toBe(false)
    })

    /*
     * 这条钉的正是「前缀匹配」的坑：字符串以开发地址开头，但 origin 是 evil.com。
     */
    it('前缀相同的其它站点不算自己人', () => {
      expect(isTrustedRendererUrl('http://localhost:5273.evil.com/', DEV)).toBe(false)
    })

    it('协议不同不算自己人', () => {
      expect(isTrustedRendererUrl('https://localhost:5273/', DEV)).toBe(false)
    })
  })

  it('空串与无法解析的地址一律不认', () => {
    expect(isTrustedRendererUrl('')).toBe(false)
    expect(isTrustedRendererUrl('not a url', DEV)).toBe(false)
  })
})
