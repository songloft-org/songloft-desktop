/**
 * 本地文件的**收件口**（main/local-files.ts）：路径从三个来源进来，排队、去重、取走即清空，
 * 同时登记进 `songloft-media://` 的白名单。
 *
 * ★ 这层的错误都不报错：少挑一个文件是「双击了没反应」，白名单漏登记是「这首歌放不出来」，
 *   队列不清是「同一首歌被播两遍」。所以断言直接打在清单与登记表上。
 * ★ `dialog` 与 `fs.statSync` 都是桩：这里验的是「挑哪些、怎么排队」，不是真的文件系统。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const { statSyncMock, showOpenDialogMock } = vi.hoisted(() => ({
  statSyncMock: vi.fn(),
  showOpenDialogMock: vi.fn()
}))

vi.mock('node:fs', () => ({ statSync: statSyncMock }))
vi.mock('electron', () => ({ dialog: { showOpenDialog: showOpenDialogMock } }))

import {
  announceLocalFiles,
  isAnnouncedLocalFile,
  openLocalFilesDialog,
  pathsFromArgv,
  queuePaths,
  rememberLocalFiles,
  setLocalFilesNotifier,
  takePendingPaths
} from './local-files'

/** 只让这几条路径「存在」（其余 statSync 一律抛 ENOENT） */
function onlyExisting(...files: string[]): void {
  const set = new Set(files)
  statSyncMock.mockImplementation((path: string) => {
    if (!set.has(path)) throw new Error('ENOENT')
    return { isFile: () => true }
  })
}

beforeEach(() => {
  statSyncMock.mockReset()
  showOpenDialogMock.mockReset()
  takePendingPaths()
  setLocalFilesNotifier(null)
})

describe('pathsFromArgv：从命令行里挑音频文件', () => {
  it('只认存在且扩展名在表里的；相对路径按那个进程的 cwd 解', () => {
    onlyExisting('/cwd/a.flac', '/music/b.mp3')

    const picked = pathsFromArgv(
      [
        '--inspect', // 开关：直接忽略
        'a.flac', // 相对 → /cwd/a.flac
        '/music/b.mp3',
        '/music/gone.ogg', // 不存在
        'songloft-desktop', // 应用自己的可执行文件，没有音频扩展名
        'notes.txt'
      ],
      '/cwd'
    )

    expect(picked).toEqual(['/cwd/a.flac', '/music/b.mp3'])
  })

  it('目录不算（只有 isFile() 为真才收）', () => {
    statSyncMock.mockImplementation(() => ({ isFile: () => false }))

    expect(pathsFromArgv(['/music/folder.flac'], '/')).toEqual([])
  })

  it('去重但保序（同一首歌连着双击两次只该出现一次）', () => {
    onlyExisting('/m/a.flac', '/m/b.flac')

    expect(pathsFromArgv(['/m/a.flac', '/m/b.flac', '/m/a.flac'], '/')).toEqual([
      '/m/a.flac',
      '/m/b.flac'
    ])
  })
})

describe('队列：排队 / 去重 / 取走即清空', () => {
  it('两次排队合并去重，取走后清空', () => {
    queuePaths(['/a.flac', '/b.flac'])
    queuePaths(['/b.flac', '/c.flac'])

    expect(takePendingPaths()).toEqual(['/a.flac', '/b.flac', '/c.flac'])
    expect(takePendingPaths()).toEqual([])
  })

  it('最多留最先的 200 条（一次拖进几百个文件时只保开头那几个）', () => {
    const many = Array.from({ length: 250 }, (_, i) => `/m/${i}.flac`)
    queuePaths(many)

    const taken = takePendingPaths()
    expect(taken).toHaveLength(200)
    expect(taken.at(0)).toBe('/m/0.flac')
    expect(taken.at(-1)).toBe('/m/199.flac')
  })

  it('announce 空批不摇铃，非空才摇（且那批还在队里）', () => {
    const ring = vi.fn()
    setLocalFilesNotifier(ring)

    announceLocalFiles([])
    expect(ring).not.toHaveBeenCalled()

    announceLocalFiles(['/x.flac'])
    expect(ring).toHaveBeenCalledTimes(1)
    expect(takePendingPaths()).toEqual(['/x.flac'])
  })
})

describe('读文件的白名单（songloft-media:// 只认这里登记过的路径）', () => {
  it('排队过的路径同时登记为可读；没登记过的不算', () => {
    queuePaths(['/w/a.flac'])

    expect(isAnnouncedLocalFile('/w/a.flac')).toBe(true)
    expect(isAnnouncedLocalFile('/w/never-opened.flac')).toBe(false)
  })

  it('直接登记（给将来别的入口留的口子）', () => {
    rememberLocalFiles(['/r/x.flac'])
    expect(isAnnouncedLocalFile('/r/x.flac')).toBe(true)
  })
})

describe('openLocalFilesDialog：对话框挑的那批', () => {
  it('去重后返回，并登记进白名单；不进队列（结果直接回给渲染层）', async () => {
    showOpenDialogMock.mockResolvedValue({
      canceled: false,
      filePaths: ['/d/a.flac', '/d/a.flac', '/d/b.mp3']
    })

    expect(await openLocalFilesDialog(null)).toEqual(['/d/a.flac', '/d/b.mp3'])
    expect(isAnnouncedLocalFile('/d/a.flac')).toBe(true)
    expect(takePendingPaths()).toEqual([])
  })

  it('取消时是空数组', async () => {
    showOpenDialogMock.mockResolvedValue({ canceled: true, filePaths: [] })

    expect(await openLocalFilesDialog(null)).toEqual([])
  })
})
