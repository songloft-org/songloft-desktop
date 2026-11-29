/**
 * 商店搜索结果的合并口径。
 *
 * 搜索框只有一颗，结果却来自两处：订阅源（后端分页）与 GitHub 发现（主进程逐仓库核对）。
 * 两者合并进**同一个列表**：订阅源条目按后端给的顺序在前，GitHub 条目按发现页自己的
 * 排序（名字命中 → stars → 最近更新）接在末尾。分页继续拉订阅源时，GitHub 那一截始终
 * 留在整个列表的最后，不会插到第二页中间。
 *
 * ★ 去重键是「入口 + 名称」（trim + 转小写）：
 *   · `entryPath` 是插件的路由身份，也是后端判安装冲突的依据 —— 同一入口才是"同一个插件位"；
 *   · 加上 `name` 是为了不把**撞名的两个不同插件**误判成同一个：同入口但名字不同时，
 *     两条都要留（GitHub 那条会带「入口冲突」徽标，用户才看得到风险）；
 *   · 不比作者：两处来源的作者字段经常一个空、一个带大小写/空格，拿来判等会漏掉大量重复。
 * ★ 只把 GitHub 一侧去重，不重排也不过滤订阅源那一侧：后端已按 `entryPath + identity`
 *   去重并排好序，本地再动会把「不同作者占同一入口」这两条合法结果吃掉。
 */
import type { StoreExt } from './extensions'

export function storeIdentity(entry: Pick<StoreExt, 'entryPath' | 'name'>): string {
  return `${entry.entryPath.trim().toLowerCase()}::${entry.name.trim().toLowerCase()}`
}

export interface MergedStoreEntries {
  entries: StoreExt[]
  /** GitHub 一侧真正并入列表的条数（去重后），用于页头计数与说明 */
  githubCount: number
}

export function mergeStoreEntries(
  registry: readonly StoreExt[],
  github: readonly StoreExt[]
): MergedStoreEntries {
  const seen = new Set(registry.map(storeIdentity))
  const tail: StoreExt[] = []
  for (const entry of github) {
    const key = storeIdentity(entry)
    if (seen.has(key)) continue
    seen.add(key)
    tail.push(entry)
  }
  return { entries: [...registry, ...tail], githubCount: tail.length }
}
