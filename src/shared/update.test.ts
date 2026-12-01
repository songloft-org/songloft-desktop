/**
 * 「本机该下哪一份安装包」的单测。
 *
 * 三种错法都得在这里被挡住，因为它们在界面上一律表现为「下载并安装成功」：
 *   * 拿免安装 zip / macOS 的 zip 当安装包（那不是给人点的）；
 *   * 拿别的架构的包（装完打不开，甚至装不上）；
 *   * 一份都挑不出来却硬塞一个（宁可说「这次的发布里没有」，也别装错）。
 */

import { describe, expect, it } from 'vitest'

import {
  pickUpdateAsset,
  isPendingUpdateUsable,
  partitionDownloadedUpdates,
  type ClientUpdateAsset,
  type PendingClientUpdate
} from './update'

function asset(name: string): ClientUpdateAsset {
  return { name, size: 1024, url: `https://github.com/o/r/releases/download/v1.3.3/${name}` }
}

const RELEASE = [
  asset('Songloft-Desktop-1.3.3-windows-x64.exe'),
  asset('Songloft-Desktop-1.3.3-windows-x64.zip'),
  asset('Songloft-Desktop-1.3.3-linux-x64.AppImage'),
  asset('Songloft-Desktop-1.3.3-linux-x64.deb'),
  asset('Songloft-Desktop-1.3.3-linux-x64.tar.gz'),
  asset('Songloft-Desktop-1.3.3-macos-arm64.dmg'),
  asset('Songloft-Desktop-1.3.3-macos-x64.dmg'),
  asset('Songloft-Desktop-1.3.3-macos-arm64.zip'),
  asset('Songloft-Desktop-1.3.3-macos-x64.zip')
]

describe('pickUpdateAsset', () => {
  it('Windows 挑 NSIS 安装包，不挑免安装 zip', () => {
    expect(
      pickUpdateAsset(RELEASE, { platform: 'win32', arch: 'x64', appImage: false })?.name
    ).toBe('Songloft-Desktop-1.3.3-windows-x64.exe')
  })

  it('macOS 按架构挑 dmg，不挑 zip', () => {
    expect(
      pickUpdateAsset(RELEASE, { platform: 'darwin', arch: 'arm64', appImage: false })?.name
    ).toBe('Songloft-Desktop-1.3.3-macos-arm64.dmg')
    expect(
      pickUpdateAsset(RELEASE, { platform: 'darwin', arch: 'x64', appImage: false })?.name
    ).toBe('Songloft-Desktop-1.3.3-macos-x64.dmg')
  })

  it('Linux 以 AppImage 运行时挑 AppImage，否则挑 deb；tar.gz 一律不挑', () => {
    expect(pickUpdateAsset(RELEASE, { platform: 'linux', arch: 'x64', appImage: true })?.name).toBe(
      'Songloft-Desktop-1.3.3-linux-x64.AppImage'
    )
    expect(
      pickUpdateAsset(RELEASE, { platform: 'linux', arch: 'x64', appImage: false })?.name
    ).toBe('Songloft-Desktop-1.3.3-linux-x64.deb')
    const tarOnly = [asset('Songloft-Desktop-1.3.3-linux-x64.tar.gz')]
    expect(pickUpdateAsset(tarOnly, { platform: 'linux', arch: 'x64', appImage: false })).toBeNull()
  })

  it('多架构候选里按本机架构挑，不跨架构兜底', () => {
    const both = [
      asset('Songloft-Desktop-1.3.3-macos-arm64.dmg'),
      asset('Songloft-Desktop-1.3.3-macos-x64.dmg')
    ]
    expect(
      pickUpdateAsset(both, { platform: 'darwin', arch: 'arm64', appImage: false })?.name
    ).toBe('Songloft-Desktop-1.3.3-macos-arm64.dmg')
    // 本机是 arm64 而 release 里只有 x64：宁可不挑，也不装错
    const x64Only = [asset('Songloft-Desktop-1.3.3-macos-x64.dmg')]
    expect(
      pickUpdateAsset(x64Only, { platform: 'darwin', arch: 'arm64', appImage: false })
    ).toBeNull()
  })

  it('名字里没写架构时照样收：命名式微调不至于让整条更新链路失效', () => {
    const renamed = [asset('Songloft-Desktop-1.3.3-windows.exe')]
    expect(
      pickUpdateAsset(renamed, { platform: 'win32', arch: 'x64', appImage: false })?.name
    ).toBe('Songloft-Desktop-1.3.3-windows.exe')
  })

  it('amd64 与 x64 是同一个架构（兼容别处生成的产物名）', () => {
    const renamed = [asset('Songloft-Desktop-1.3.3-windows-amd64.exe')]
    expect(
      pickUpdateAsset(renamed, { platform: 'win32', arch: 'x64', appImage: false })?.name
    ).toBe('Songloft-Desktop-1.3.3-windows-amd64.exe')
  })

  it('不认识的平台返回 null（别把某个平台的包塞给别的平台）', () => {
    expect(
      pickUpdateAsset(RELEASE, { platform: 'freebsd', arch: 'x64', appImage: false })
    ).toBeNull()
  })
})

describe('partitionDownloadedUpdates', () => {
  function record(
    version: string,
    downloadedAt: number,
    name = `pkg-${version}.deb`
  ): PendingClientUpdate {
    return { path: `/updates/${name}`, version, name, size: 1024, downloadedAt }
  }

  it('空列表与单条都只给出空的一边', () => {
    expect(partitionDownloadedUpdates([], null)).toEqual({ keep: [], drop: [] })
    const only = record('v1.0.0', 1)
    expect(partitionDownloadedUpdates([only], null)).toEqual({ keep: [only], drop: [] })
  })

  it('只留下载时间最新的那一份', () => {
    const old = record('v1.0.0', 100)
    const latest = record('v1.2.0', 300)
    const middle = record('v1.1.0', 200)
    expect(partitionDownloadedUpdates([old, latest, middle], null)).toEqual({
      keep: [latest],
      drop: [old, middle]
    })
  })

  it('时间并列时版本号高的赢，再并列取靠前的那条', () => {
    const low = record('v1.0.0', 100)
    const high = record('v1.1.0', 100)
    expect(partitionDownloadedUpdates([low, high], null).keep).toEqual([high])
    expect(partitionDownloadedUpdates([high, low], null).keep).toEqual([high])

    const twin = record('v1.1.0', 100, 'pkg-twin.deb')
    expect(partitionDownloadedUpdates([high, twin], null).keep).toEqual([high])
  })

  it('待安装那一份即使不是最新也保留', () => {
    const pending = record('v1.0.0', 100)
    const latest = record('v1.2.0', 300)
    expect(partitionDownloadedUpdates([pending, latest], pending.path)).toEqual({
      keep: [pending, latest],
      drop: []
    })
  })

  it('待安装路径不在记录里时不影响判定（那份由主进程的目录扫描守住）', () => {
    const old = record('v1.0.0', 100)
    const latest = record('v1.2.0', 300)
    expect(partitionDownloadedUpdates([old, latest], '/updates/elsewhere.deb')).toEqual({
      keep: [latest],
      drop: [old]
    })
  })
})

describe('isPendingUpdateUsable', () => {
  const host = { platform: 'win32', arch: 'x64', appImage: false }
  const pending = {
    path: 'C:\\Users\\me\\Downloads\\Songloft-Desktop-1.3.3-windows-x64.exe',
    version: 'v1.3.3',
    name: 'Songloft-Desktop-1.3.3-windows-x64.exe',
    size: 1024,
    downloadedAt: 1
  }

  it('版本更新、扩展名可装、大小一致时可用', () => {
    expect(isPendingUpdateUsable(pending, host, '1.2.0', 1024)).toBe(true)
  })

  it('目标版本不新（已装或更旧）就不用再提示', () => {
    expect(isPendingUpdateUsable(pending, host, '1.3.3', 1024)).toBe(false)
    expect(isPendingUpdateUsable(pending, host, '1.4.0', 1024)).toBe(false)
  })

  it('文件大小对不上就不碰它（被删、被截断、被换掉）', () => {
    expect(isPendingUpdateUsable(pending, host, '1.2.0', 1023)).toBe(false)
    expect(isPendingUpdateUsable(pending, host, '1.2.0', 0)).toBe(false)
  })

  it('扩展名必须是本机能装的那种', () => {
    const zip = { ...pending, name: 'Songloft-Desktop-1.3.3-windows-x64.zip' }
    expect(isPendingUpdateUsable(zip, host, '1.2.0', 1024)).toBe(false)

    // Linux 以 deb 运行时，AppImage 不是本机该装的那一种
    const appImage = { ...pending, name: 'Songloft-Desktop-1.3.3-linux-x64.AppImage' }
    expect(
      isPendingUpdateUsable(
        appImage,
        { platform: 'linux', arch: 'x64', appImage: false },
        '1.2.0',
        1024
      )
    ).toBe(false)
    expect(
      isPendingUpdateUsable(
        appImage,
        { platform: 'linux', arch: 'x64', appImage: true },
        '1.2.0',
        1024
      )
    ).toBe(true)
  })
})
