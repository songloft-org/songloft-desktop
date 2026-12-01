/**
 * 后端插件模型 → 扩展页现有 UI 模型。
 *
 * UI 组件在原型阶段吃 InstalledExt / StoreExt；真数据接入时不要把它们改成「半真半假」，
 * 而是集中做一层适配：字段映射（snake_case → camelCase 已在 shared/plugin 做完）、
 * 状态枚举转换、来源文案派生都只在这里出现一次。
 */
import { registryRowKey, type RegistryEntry } from '@/api/plugins'
import { toneOf, type InstalledExt, type StoreExt } from './extensions'
import { pluginIconPath, type JSPlugin } from '@shared/plugin'
import { GITHUB_DISCOVERY_NAME } from '@shared/ipc'
import {
  discoveryRowKey,
  type DiscoveryInstallState,
  type GithubDiscoveryPlugin
} from '@shared/github-discovery'

function hostOf(url: string): string {
  if (!url) return ''
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** 已装插件 → 管理页行。pinned / update / showInNav 都是外层从服务端设置或检查结果带进来的，不是插件字段 */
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
    icon: pluginIconPath(plugin),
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

/**
 * GitHub 发现条目 → 商店卡片。
 *
 * 走的是同一份 StoreExt，卡片 JSX 与订阅源条目共用；只多出 GitHub 专有的
 * 仓库 / star / release / 兼容性字段。动作统一由 shared 的 discoveryInstallState
 * 判定后再落进 StoreExt 那几个已有字段，避免商店与发现各写一套按钮口径。
 */
export function discoveryToStoreExt(
  plugin: GithubDiscoveryPlugin,
  state: DiscoveryInstallState
): StoreExt {
  const { manifest, repository } = plugin
  const sameRepo = state.action === 'update' || state.action === 'reinstall'
  return {
    id: discoveryRowKey(plugin),
    name: manifest.name,
    version: manifest.version,
    author: manifest.author || repository.fullName.split('/')[0] || '',
    desc: manifest.description,
    entryPath: manifest.entryPath,
    source: GITHUB_DISCOVERY_NAME,
    sourceKind: 'github',
    repository: repository.fullName,
    releaseUrl: plugin.releaseUrl,
    githubRepoId: repository.id,
    stars: repository.stars,
    permissions: manifest.permissions,
    homepage: manifest.homepage || plugin.releaseUrl,
    downloadUrl: plugin.downloadUrl,
    sourceUrl: '',
    installed: sameRepo,
    installedVersion: state.installedVersion || undefined,
    hasUpdate: state.hasUpdate,
    conflict: state.action === 'overwrite',
    conflictWith: state.action === 'overwrite' ? (state.occupant?.name ?? '') : undefined,
    incompatible: state.incompatible,
    minHostVersion: manifest.minHostVersion,
    tone: toneOf(manifest.entryPath || manifest.name)
  }
}
