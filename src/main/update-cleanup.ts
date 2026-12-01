/**
 * 旧安装包的自动清理：只留最近下载的那一份，外加待安装的那一份。
 *
 * 与 update-download.ts 的分工：那边负责「下」，这里负责「下完之后把目录收拾干净」。
 * 不做这件事的后果是 updates/ 里越堆越多 —— 同版本的 `name-2.ext` 副本、用户没装的旧版、
 * 崩溃残留的 `.part`，都占着磁盘却没人再会用到它们。
 *
 * ★ 全程静默：内部簿记，不弹提示、不刷 UI。清理失败也不能把一次成功的下载报成失败，
 *   所以异常在这里吞掉，只留一条主进程日志。
 */

import { lstat, readdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { partitionDownloadedUpdates, type PendingClientUpdate } from '@shared/update'

import { insideUpdatesDir } from './pending-update'
import { updatesDir } from './update-download'

/** ConfigStore 结构化满足这个最小接口，测试也不必拉起整份配置 */
export interface UpdatePruneStore {
  listDownloadedUpdates(): PendingClientUpdate[]
  getPendingUpdate(): PendingClientUpdate | null
  removeDownloadedUpdates(versions: readonly string[]): void
}

/** 只认普通文件：符号链接与目录一概不碰（配置可改，目录内容也可能被人动过） */
async function isRegularFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile()
  } catch {
    return false
  }
}

/**
 * 清一次更新目录。
 *
 * @param store 已下载记录与待安装记录的来源
 * @param protectedPaths 额外要保住的路径（在途下载正在写的 `.part`，见 inFlightUpdatePaths）
 */
export async function pruneUpdatePackages(
  store: UpdatePruneStore,
  protectedPaths: readonly string[] = []
): Promise<void> {
  try {
    const records = store.listDownloadedUpdates()
    const pendingPath = store.getPendingUpdate()?.path ?? null
    const { keep, drop } = partitionDownloadedUpdates(records, pendingPath)

    /*
     * 被淘汰的记录：路径先过 insideUpdatesDir（配置 JSON 是用户可改的，不能让一条记录
     * 把删除引到任意路径上），再确认是普通文件。判据不过的只裁记录、不碰磁盘。
     */
    for (const record of drop) {
      if (insideUpdatesDir(record.path) && (await isRegularFile(record.path))) {
        await rm(record.path, { force: true })
      }
    }
    store.removeDownloadedUpdates(drop.map((record) => record.version))

    /*
     * 再扫一遍目录：没记进配置的残留（`.part`、`name-2.ext`、旧版本手工放进去的包）
     * 也清掉。保留集用绝对路径比对，避免 `./x` 与 `x` 写成两种样子时误删。
     */
    const keepPaths = new Set([
      ...keep.map((record) => resolve(record.path)),
      ...(pendingPath ? [resolve(pendingPath)] : []),
      ...protectedPaths.map((path) => resolve(path))
    ])
    const dir = updatesDir()
    let entries: string[] = []
    try {
      entries = await readdir(dir)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    for (const entry of entries) {
      const path = join(dir, entry)
      if (keepPaths.has(resolve(path)) || !insideUpdatesDir(path)) continue
      if (!(await isRegularFile(path))) continue
      await rm(path, { force: true })
    }
  } catch (error) {
    console.warn('[update] 清理旧安装包失败', error)
  }
}
