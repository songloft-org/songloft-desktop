/**
 * 「扩展管理」与「扩展商店」共用的更新事实映射。
 *
 * 管理页过去只认后端 `/jsplugins/{id}/check-update`，而那个接口依赖插件包内的
 * `updateUrl`：从订阅源 / GitHub 发现装上的包通常没有这个字段，于是明明商店里写着
 * 「有新版本」，管理页却永远说「已是最新版」。这里把商店已经算好的 `hasUpdate`
 * （后端按版本号比较，见服务端 resolveInstallState / discoveryInstallState）落成
 * 按**已安装插件数字 id** 索引的更新表，两页从此看同一份事实。
 *
 * ★ 只做纯映射，不碰网络、不碰 store：安装状态 / 版本比较的判定权仍在后端与商店，
 *   这里只负责「把商店那条对到本机哪一个插件、升级要带哪些参数」。
 */

import { comparePluginVersions } from '@shared/github-discovery'
import type { JSPlugin } from '@shared/plugin'

import type { StoreExt } from './extensions'

export interface PluginUpdateInfo {
  /** 可升级到的版本（远端版本） */
  version: string
  /**
   * 更新从哪来：
   * · self     = 插件自带 updateUrl，走后端 `/jsplugins/{id}/update`；
   * · registry = 订阅源条目，走 `/jsplugins/registry/install`（带 source_url 解析私有源 token）；
   * · github   = GitHub 发现条目，同样走 registry/install，但下载要走 GitHub 加速代理。
   */
  source: 'self' | 'registry' | 'github'
  /** 升级要用的包地址（self 走后端自带逻辑，不需要它） */
  downloadUrl?: string
  /** 私有源身份：后端按它取已保存的 token */
  sourceUrl?: string
  /** GitHub 加速代理前缀（仅 github 条目） */
  githubProxy?: string
  /** GitHub 仓库数字 id：升级成功后写回 githubInstalls 的凭据 */
  githubRepoId?: number
}

export type PluginUpdateMap = Record<number, PluginUpdateInfo>

/**
 * 商店行 → 更新表。
 *
 * ★ 用 `entryPath` 对回本机插件：后端保证同一时刻一个入口只装一个插件，商店每一行
 *   的 `installed` 又是后端按「入口 + 身份」判过的，所以这里的匹配不会把冲突条目
 *   （installed=false）误认成本机插件的更新。
 * ★ 商店行缺水版本 / 没标 installed / 本机找不到对应插件，一律跳过 —— 宁可少提示一次，
 *   也不要给用户一个点下去必失败的「可更新」。
 */
/**
 * 后端判出的 has_update 的最后一道复核：声称的远端版本必须**严格比本机已装版本新**。
 *
 * ★ 为什么客户端还要再比一次：`has_update` 是后端按它自己那份数据判的（注册表条目对
 *   后端记录的已装版本），后端记录过期或比较口径不一致时，会出现「本机装的就是这个
 *   版本，徽标还提示可更新到这个版本」。界面显示的已装版本来自客户端自己的插件表，
 *   以它为基准再卡一道，徽标就永远不会跟版本角标自相矛盾。
 * ★ 任一侧版本认不出来（含 dev 这类写法）时维持后端结论 —— 宁可错信一次后端，
 *   不把真更新藏掉；解析得出的「同版本 / 更旧」才判否。远端为空串永远不算更新。
 */
export function updateBeatInstalled(remote: string, installed: string): boolean {
  if (!remote) return false
  const comparison = comparePluginVersions(remote, installed)
  return comparison == null ? true : comparison > 0
}

export function updatesFromStoreRows(
  rows: readonly StoreExt[],
  installed: readonly JSPlugin[],
  options: { githubProxy?: string } = {}
): PluginUpdateMap {
  const byEntry = new Map<string, JSPlugin>()
  for (const plugin of installed) {
    if (plugin.entryPath) byEntry.set(plugin.entryPath, plugin)
  }
  let result: PluginUpdateMap = {}
  for (const row of rows) {
    if (!row.hasUpdate || !row.installed || !row.entryPath || !row.version) continue
    const plugin = byEntry.get(row.entryPath)
    if (!plugin) continue
    // has_update 是后端按它自己那份已装记录判的；以界面显示的本机版本再复核一道，
    // 「已是这个版本还提示可更新到这个版本」的徽标不该出现（见 updateBeatInstalled）。
    if (!updateBeatInstalled(row.version, plugin.version)) continue
    const source = row.sourceKind === 'github' ? 'github' : 'registry'
    const info: PluginUpdateInfo = {
      version: row.version,
      source,
      downloadUrl: row.downloadUrl || undefined,
      sourceUrl: row.sourceUrl || undefined,
      githubProxy: source === 'github' ? options.githubProxy || undefined : undefined,
      githubRepoId: source === 'github' ? row.githubRepoId : undefined
    }
    result = mergePluginUpdates(result, { [plugin.id]: info })
  }
  return result
}

/**
 * 合并两份更新表：版本更高者胜；版本相同或认不出来时保留先到的那份，避免商店与
 * 注册表两条线反复刷新时徽标上的版本号来回跳。
 */
export function mergePluginUpdates(
  base: PluginUpdateMap,
  incoming: PluginUpdateMap
): PluginUpdateMap {
  const result: PluginUpdateMap = { ...base }
  for (const [key, info] of Object.entries(incoming)) {
    const id = Number(key)
    const current = result[id]
    if (!current) {
      result[id] = info
      continue
    }
    const comparison = comparePluginVersions(info.version, current.version)
    if (comparison != null && comparison > 0) result[id] = info
  }
  return result
}

/** 只留仍在本机装着的插件：卸载 / 换服务器后不该留下孤儿徽标 */
export function prunePluginUpdates(
  map: PluginUpdateMap,
  installed: readonly JSPlugin[]
): PluginUpdateMap {
  const ids = new Set(installed.map((plugin) => plugin.id))
  const result: PluginUpdateMap = {}
  for (const [key, info] of Object.entries(map)) {
    if (ids.has(Number(key))) result[Number(key)] = info
  }
  return result
}

/** 单插件自带更新源那条线的结果，形状与商店来源统一；远端不比已装新时不进表 */
export function selfPluginUpdate(
  id: number,
  version: string,
  installedVersion: string
): PluginUpdateMap {
  if (!version || !updateBeatInstalled(version, installedVersion)) return {}
  return { [id]: { version, source: 'self' } }
}
