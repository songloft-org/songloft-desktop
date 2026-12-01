/**
 * 旧安装包清理：两份记录（已下载 / 待安装）与 updates/ 目录里的实际文件必须对得上。
 *
 * ★ 这里用真实的临时目录与 `node:fs`，因为要断言的正是「哪些文件被删、哪些没被碰」。
 *   安全边界（目录外路径、符号链接、目录本身）尤其值得钉住：配置 JSON 是用户可改的。
 */

import { lstat, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PendingClientUpdate } from '@shared/update'

const paths = vi.hoisted(() => ({ userData: '' }))

vi.mock('electron', () => ({
  app: { getPath: () => paths.userData, getVersion: () => '1.0.0' },
  shell: {},
  // update-download → net-path 在模块顶层 import 了这两个名字
  net: {},
  session: {}
}))

import { pruneUpdatePackages, type UpdatePruneStore } from './update-cleanup'

class FakeStore implements UpdatePruneStore {
  readonly removed: string[] = []

  constructor(
    private records: PendingClientUpdate[],
    private pending: PendingClientUpdate | null = null
  ) {}

  listDownloadedUpdates(): PendingClientUpdate[] {
    return this.records.map((record) => ({ ...record }))
  }

  getPendingUpdate(): PendingClientUpdate | null {
    return this.pending ? { ...this.pending } : null
  }

  removeDownloadedUpdates(versions: readonly string[]): void {
    this.removed.push(...versions)
    this.records = this.records.filter((record) => !versions.includes(record.version))
  }

  remaining(): string[] {
    return this.records.map((record) => record.version)
  }
}

function record(
  version: string,
  downloadedAt: number,
  name = `${version}.deb`
): PendingClientUpdate {
  return { path: '', version, name, size: 10, downloadedAt }
}

let root: string
let dir: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'songloft-prune-'))
  paths.userData = root
  dir = join(root, 'updates')
  await mkdir(dir)
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function put(name: string): Promise<string> {
  const path = join(dir, name)
  await writeFile(path, 'x'.repeat(10))
  return path
}

async function names(): Promise<string[]> {
  return readdir(dir)
}

describe('pruneUpdatePackages', () => {
  it('只留最新包与待安装包：旧包、同版本副本、.part 残留一并清掉', async () => {
    const old = record('v1.0.0', 100)
    const pending = record('v1.1.0', 200)
    const latest = record('v1.2.0', 300)
    old.path = await put('old.deb')
    pending.path = await put('pending.deb')
    latest.path = await put('latest.deb')
    await put('old-2.deb')
    await put('half.part')

    const store = new FakeStore([old, pending, latest], pending)
    await pruneUpdatePackages(store)

    expect(await names()).toEqual(['latest.deb', 'pending.deb'])
    expect(store.remaining()).toEqual(['v1.1.0', 'v1.2.0'])
    expect(store.removed).toEqual(['v1.0.0'])
  })

  it('待安装包即使更旧也留着（用户下载了新版又回退）', async () => {
    const pending = record('v1.0.0', 100)
    const latest = record('v1.2.0', 300)
    pending.path = await put('pending.deb')
    latest.path = await put('latest.deb')
    const store = new FakeStore([pending, latest], pending)

    await pruneUpdatePackages(store)

    expect((await names()).sort()).toEqual(['latest.deb', 'pending.deb'])
    expect(store.removed).toEqual([])
  })

  it('记录指向目录外时只裁记录，不删盘上的文件', async () => {
    const outside = join(root, 'outside.deb')
    await writeFile(outside, 'x'.repeat(10))
    const stale = record('v1.0.0', 100)
    stale.path = outside
    const latest = record('v1.2.0', 300)
    latest.path = await put('latest.deb')
    const store = new FakeStore([stale, latest])

    await pruneUpdatePackages(store)

    expect((await lstat(outside)).isFile()).toBe(true)
    expect(await names()).toEqual(['latest.deb'])
    expect(store.removed).toEqual(['v1.0.0'])
  })

  it('符号链接与子目录不跟随、不删', async () => {
    const target = join(root, 'target.deb')
    await writeFile(target, 'x'.repeat(10))
    const link = join(dir, 'link.deb')
    await symlink(target, link)
    await mkdir(join(dir, 'subdir'))
    const latest = record('v1.2.0', 300)
    latest.path = await put('latest.deb')

    await pruneUpdatePackages(new FakeStore([latest]))

    expect((await lstat(link)).isSymbolicLink()).toBe(true)
    expect((await lstat(target)).isFile()).toBe(true)
    expect(await names()).toEqual(['latest.deb', 'link.deb', 'subdir'])
  })

  it('在途下载正在写的 .part 保住（多窗口下第二次下载先于清理开始）', async () => {
    const latest = record('v1.2.0', 300)
    latest.path = await put('latest.deb')
    const temp = await put('next.part')

    await pruneUpdatePackages(new FakeStore([latest]), [temp])

    expect((await names()).sort()).toEqual(['latest.deb', 'next.part'])
  })

  it('更新目录还不存在时什么也不做，也不抛', async () => {
    await rm(dir, { recursive: true, force: true })
    await expect(pruneUpdatePackages(new FakeStore([]))).resolves.toBeUndefined()
  })
})
