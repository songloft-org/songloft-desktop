/**
 * `releaseAssets`：把 GitHub 的 release 响应收成「候选资产」清单。
 *
 * ★ 这条一错，症状是「检查更新说没有新版本」或「下到一个 404」：GitHub 在资产还没
 *   传完时会给出缺字段的记录（没有 size、甚至没有下载地址），拿它去下载只会失败。
 *   真正的挑包规则（平台 / 架构 / AppImage）在 shared/update.ts，已有单测；这里只管收口。
 */

import { describe, expect, it, vi } from 'vitest'

// 模块顶层 import 了 electron（app）与 net-path（net / session）
vi.mock('electron', () => ({
  app: { getVersion: () => '1.4.3' },
  net: {},
  session: {}
}))

import { releaseAssets } from './release'

describe('releaseAssets', () => {
  it('只收「有名字 + 有下载地址」的项，size 缺省按 0', () => {
    const assets = releaseAssets({
      assets: [
        { name: 'a.deb', size: 1024, browser_download_url: 'https://github.com/a.deb' },
        { name: 'b.zip', browser_download_url: 'https://github.com/b.zip' },
        { name: 'no-url.zip' },
        { browser_download_url: 'https://github.com/no-name.zip' }
      ]
    })

    expect(assets).toEqual([
      { name: 'a.deb', size: 1024, url: 'https://github.com/a.deb' },
      { name: 'b.zip', size: 0, url: 'https://github.com/b.zip' }
    ])
  })

  it('响应里根本没有 assets（草稿 / 刚创建的 release）→ 空清单', () => {
    expect(releaseAssets({})).toEqual([])
    expect(releaseAssets({ assets: [] })).toEqual([])
  })

  it('保持 GitHub 给的顺序（挑包按名字匹配，顺序本身不影响，但不要打乱）', () => {
    const names = ['z.deb', 'a.deb', 'm.AppImage']
    const assets = releaseAssets({
      assets: names.map((name) => ({
        name,
        size: 1,
        browser_download_url: `https://github.com/${name}`
      }))
    })

    expect(assets.map((asset) => asset.name)).toEqual(names)
  })
})
