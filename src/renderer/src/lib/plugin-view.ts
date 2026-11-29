/**
 * 后端插件模型 → 扩展页现有 UI 模型。
 *
 * UI 组件在原型阶段吃 InstalledExt / StoreExt；真数据接入时不要把它们改成「半真半假」，
 * 而是集中做一层适配：字段映射（snake_case → camelCase 已在 shared/plugin 做完）、
 * 状态枚举转换、来源文案派生都只在这里出现一次。
 */
import { registryRowKey, type RegistryEntry } from '@/api/plugins'
import { toneOf, type InstalledExt, type StoreExt } from './extensions'
import type { JSPlugin } from '@shared/plugin'

function hostOf(url: string): string {
  if (!url) return ''
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** 已装插件 → 管理页行。pinned / update / showInNav 是界面本地状态，不由后端提供 */
export function pluginToInstalledExt(
  plugin: JSPlugin,
  options: { pinned?: boolean; update?: string; showInNav?: boolean } = {}
): InstalledExt {
  return {
    id: String(plugin.id),
    name: plugin.name,
    version: plugin.version,
    author: plugin.author,
    desc: plugin.description,
    entryPath: plugin.entryPath,
    status:
      plugin.status === 'active' ? 'active' : plugin.status === 'error' ? 'error' : 'disabled',
    pinned: options.pinned,
    showInNav: options.showInNav,
    update: options.update,
    tone: toneOf(plugin.entryPath || plugin.name),
    homepage: plugin.homepage,
    source: hostOf(plugin.homepage),
    renderEngine: plugin.renderEngine,
    permissions: plugin.permissions,
    license: plugin.license,
    minHostVersion: plugin.minHostVersion,
    updatedAt: plugin.updatedAt
  }
}

/** 商店条目 → 商店卡片。真实条目无 stars / tone，按 entryPath 派生色调即可 */
export function registryToStoreExt(entry: RegistryEntry): StoreExt {
  return {
    id: registryRowKey(entry),
    name: entry.name,
    version: entry.version,
    author: entry.author,
    desc: entry.description,
    entryPath: entry.entryPath,
    source: entry.sourceName,
    installed: entry.installed,
    installedVersion: entry.installedVersion,
    hasUpdate: entry.hasUpdate,
    conflict: entry.conflict,
    conflictWith: entry.conflictWith,
    homepage: entry.homepage,
    icon: entry.icon,
    downloadUrl: entry.downloadUrl,
    sourceUrl: entry.sourceUrl,
    tone: toneOf(entry.entryPath || entry.name)
  }
}
