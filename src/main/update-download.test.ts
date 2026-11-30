/**
 * 安装包下载里**两道跟安全有关的纯判断**：落盘文件名、上游地址。
 *
 * ★ 为什么值得单独测：这两道闸挡的是「发布里塞一个奇怪的名字 / 指向别的主机」——
 *   前者决定文件写到哪儿，后者决定应用会不会去下载并**打开**一个来路不明的文件。
 *   它们都不会在正常发布里报错，只有出事那一天才会被用到，所以只能靠断言钉住。
 */

import { describe, expect, it, vi } from 'vitest'

// 模块顶层 import 了 electron（app / shell）与 net-path（net / session）：本组用例用不到，
// 但缺任何一个具名导出都会在链接期直接抛错。
vi.mock('electron', () => ({
  app: { getPath: () => '/tmp/songloft-test', getVersion: () => '1.0.0' },
  shell: { openPath: async () => '', showItemInFolder: () => undefined },
  net: {},
  session: {}
}))

import { safeName, validateAssetUrl } from './update-download'

describe('safeName：发布里的资产名 → 本地文件名', () => {
  it('只取最后一段（路径不能把文件带出更新目录）', () => {
    expect(safeName('../../.bashrc')).toBe('.bashrc')
    expect(safeName('/etc/cron.d/evil.deb')).toBe('evil.deb')
    // Windows 风格的分隔符：POSIX 上 `basename` 不认 `\`，那几段会走下面的「非法字符」规则。
    // 无论哪条路，结果里都不能再有反斜杠（否则拼出来的路径在 Windows 上会多出一层目录）。
    expect(safeName('C:\\Windows\\Temp\\x.exe')).not.toContain('\\')
  })

  it('文件名里非法的字符换成下划线', () => {
    expect(safeName('a:b*c?.exe')).toBe('a_b_c_.exe')
    expect(safeName('a|b"c<d>e.exe')).toBe('a_b_c_d_e.exe')
  })

  it('控制字符也换掉（它们会让路径在日志与 shell 里变成另一副样子）', () => {
    expect(safeName('a\u0000b\u001fc.deb')).toBe('a_b_c.deb')
  })

  it('中文与空格原样保留（真实产物名就那么长）', () => {
    expect(safeName('Songloft Desktop-1.4.3-linux-x64.deb')).toBe(
      'Songloft Desktop-1.4.3-linux-x64.deb'
    )
    expect(safeName('安装包.deb')).toBe('安装包.deb')
  })

  it('空名 / 纯空白的 / . / .. 一律拒绝', () => {
    expect(() => safeName('')).toThrow('不可用')
    expect(() => safeName('   ')).toThrow('不可用')
    expect(() => safeName('.')).toThrow('不可用')
    expect(() => safeName('..')).toThrow('不可用')
    expect(() => safeName('../..')).toThrow('不可用')
  })
})

describe('validateAssetUrl：只去 GitHub 拿安装包', () => {
  it('https 的 github.com 放行', () => {
    expect(
      validateAssetUrl(
        'https://github.com/songloft-org/songloft-desktop/releases/download/v1/a.deb'
      )
    ).toBe('https://github.com/songloft-org/songloft-desktop/releases/download/v1/a.deb')
  })

  it('GitHub 的资产 CDN（*.githubusercontent.com）也放行', () => {
    expect(validateAssetUrl('https://objects.githubusercontent.com/x/y/z.deb?token=1')).toBe(
      'https://objects.githubusercontent.com/x/y/z.deb?token=1'
    )
  })

  it('http（明文）一律拒绝', () => {
    expect(() => validateAssetUrl('http://github.com/a.deb')).toThrow('https')
  })

  it('别的协议也拒绝（file: / data: 这一类不能当安装包地址）', () => {
    expect(() => validateAssetUrl('file:///etc/passwd')).toThrow('https')
    expect(() => validateAssetUrl('data:text/plain,hi')).toThrow('https')
  })

  it('不是 GitHub 的主机一律拒绝', () => {
    expect(() => validateAssetUrl('https://evil.example.com/a.deb')).toThrow('意料之外的主机')
  })

  /*
   * 两条同形攻击：字符串里带 github.com、但主机不是它。
   *   · github.com.evil.com —— 前缀像；
   *   · evilgithub.com     —— 后缀像（所以判据用 host === 'github.com' 或 .githubusercontent.com 后缀，
   *                           而不是 includes）。
   */
  it('长得像 GitHub 的域名不算', () => {
    expect(() => validateAssetUrl('https://github.com.evil.com/a.deb')).toThrow('意料之外的主机')
    expect(() => validateAssetUrl('https://evilgithub.com/a.deb')).toThrow('意料之外的主机')
    expect(() => validateAssetUrl('https://githubusercontent.com/a.deb')).toThrow('意料之外的主机')
  })

  it('主机名不区分大小写', () => {
    expect(validateAssetUrl('https://GitHub.com/a.deb')).toBe('https://github.com/a.deb')
  })

  /*
   * 带端口的照旧放行：判据是 `url.hostname`（不含端口）。多一个端口不构成越权 ——
   * 那仍然要求一张 github.com 的合法证书，与「换一台主机」是两件事。
   */
  it('github.com 上的非标准端口仍算 GitHub', () => {
    expect(validateAssetUrl('https://github.com:8443/a.deb')).toBe('https://github.com:8443/a.deb')
  })

  it('不是个 URL 就拒绝', () => {
    expect(() => validateAssetUrl('not a url')).toThrow('地址无效')
    expect(() => validateAssetUrl('')).toThrow('地址无效')
  })
})
