/**
 * 「待安装的那份安装包还在不在它该在的地方」—— 这一判据是 `shell.openPath` 之前**最后**一道闸。
 *
 * ★ 背景：那份记录是 userData 里一份**用户与别的程序都能改**的 JSON，而主进程会按它
 *   `openPath`（等于「打开 / 执行这个文件」）。所以判据必须只认 updates/ 目录里面的路径，
 *   而且要挡住 `..` 与「同前缀的兄弟目录」这两种绕法。
 */

import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => '/home/u/.config/songloft-desktop', getVersion: () => '1.4.3' },
  shell: { openPath: async () => '' },
  // update-download → net-path 那一链在模块顶层 import 了这两个名字
  net: {},
  session: {}
}))

import { insideUpdatesDir } from './pending-update'

const DIR = '/home/u/.config/songloft-desktop/updates'

describe('insideUpdatesDir', () => {
  it('更新目录里的文件才算数', () => {
    expect(insideUpdatesDir(`${DIR}/Songloft-Desktop-1.4.4-linux-x64.deb`)).toBe(true)
    expect(insideUpdatesDir(`${DIR}/sub/x.AppImage`)).toBe(true)
  })

  it('目录本身不算（那一格该是文件）', () => {
    expect(insideUpdatesDir(DIR)).toBe(false)
  })

  it('用 .. 爬出去的路径不算', () => {
    expect(insideUpdatesDir(`${DIR}/../config.json`)).toBe(false)
    expect(insideUpdatesDir(`${DIR}/../../.bashrc`)).toBe(false)
    expect(insideUpdatesDir(`${DIR}/sub/../../outside.deb`)).toBe(false)
  })

  /*
   * 同前缀的兄弟目录（`updates-evil/`）在**字符串**上以 updates 开头 —— 这正是
   * `startsWith` 会放过去的那一类，判据用的是 path.relative，所以它进不来。
   */
  it('同前缀的兄弟目录不算', () => {
    expect(insideUpdatesDir('/home/u/.config/songloft-desktop/updates-evil/x.deb')).toBe(false)
    expect(insideUpdatesDir('/home/u/.config/songloft-desktop/updates.bak/x.deb')).toBe(false)
  })

  it('完全在别处的路径不算', () => {
    expect(insideUpdatesDir('/tmp/evil.deb')).toBe(false)
    expect(insideUpdatesDir('/home/u/.config/songloft-desktop/other.deb')).toBe(false)
    expect(insideUpdatesDir('/etc/passwd')).toBe(false)
  })

  it('相对路径会先按 cwd 解析再判（不会因为「看起来在里面」而放行）', () => {
    expect(insideUpdatesDir('evil.deb')).toBe(false)
    expect(insideUpdatesDir('../evil.deb')).toBe(false)
  })
})
