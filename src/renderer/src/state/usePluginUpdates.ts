/**
 * 扩展更新的共享事实表（按插件数字 id 索引）。
 *
 * 管理页不再自己拿一份局部 `updates`：订阅源注册表与商店页算出的更新都写进这里，
 * 两处看见的版本号一致。写表的规则只有三条：
 *   1. 订阅源那一档由 `refreshRegistryUpdates` 全量重扫后替换（旧的 registry 条目先丢）；
 *   2. 商店页加载完调用 `applyStoreRows` **并入**（它分页加载、只看到一小部分，不能整档替换）；
 *   3. 插件自带 updateUrl 的检查结果（`applySelfUpdate`）保留，直到刷新 / 升级清掉。
 *
 * ★ 按 baseUrl 隔离：换服务器时旧那台的「可更新」不能留在新服务器上。
 * ★ 注册表分页大小用后端上限 100，后端对完整列表有 5 分钟缓存，翻页很便宜；
 *   `force` 只给手动刷新 / 检查更新，自动进入扩展面时不传。
 */

import { create } from 'zustand'

import type { JSPlugin } from '@shared/plugin'
import type { ApiClient } from '@/api/client'
import { refreshRegistry } from '@/api/plugins'
import type { StoreExt } from '@/lib/extensions'
import {
  mergePluginUpdates,
  prunePluginUpdates,
  selfPluginUpdate,
  updatesFromStoreRows,
  type PluginUpdateInfo,
  type PluginUpdateMap
} from '@/lib/plugin-updates'
import { registryToStoreExt } from '@/lib/plugin-view'

import { useAuth } from './useAuth'

const REGISTRY_PAGE_SIZE = 100

/** 在途请求的序号：换服务器 / reset 时让旧响应作废，不能覆盖新结果 */
let refreshSeq = 0

export interface PluginUpdatesState {
  updates: PluginUpdateMap
  /** 这份表属于哪台服务器（baseUrl） */
  loadedFor: string | null
  loading: boolean
  error: string | null
  /**
   * 全量重扫订阅源注册表（分页到 total），把 registry 那一档换成最新结果。
   * 不抛异常：失败只写 error，界面按「没有更新」显示，免得进扩展面就弹错。
   */
  refreshRegistryUpdates: (
    client: ApiClient,
    installed: readonly JSPlugin[],
    options?: { force?: boolean; githubProxy?: string }
  ) => Promise<void>
  /** 商店页把已合并的两类卡片并入（不额外发网络请求；分页未加载完也不抹掉别处的更新） */
  applyStoreRows: (
    rows: readonly StoreExt[],
    installed: readonly JSPlugin[],
    githubProxy?: string
  ) => void
  /**
   * 插件自带 updateUrl 的检查结果写进表。远端版本不比已装版本新时不写
   * （后端 has_update 与本机版本对不上，见 lib/plugin-updates 的复核），返回是否真的
   * 写入，调用方据此定文案（「有新版」还是「已是最新版」）。
   */
  applySelfUpdate: (id: number, version: string, installedVersion: string) => boolean
  clearUpdate: (id: number) => void
  clearAll: () => void
  reset: () => void
}

export const usePluginUpdates = create<PluginUpdatesState>((set, get) => {
  /** 换服务器就清表；首调用（loadedFor=null）也顺手把 baseUrl 记下来 */
  const syncServer = (): string => {
    const baseUrl = useAuth.getState().baseUrl ?? ''
    if (get().loadedFor !== baseUrl) {
      refreshSeq += 1
      set({ updates: {}, loadedFor: baseUrl, loading: false, error: null })
    }
    return baseUrl
  }

  /** 清掉某几档来源后并入新结果，并按当前已装插件剪枝 */
  const replaceSources = (
    incoming: PluginUpdateMap,
    installed: readonly JSPlugin[],
    sources: readonly PluginUpdateInfo['source'][]
  ): void => {
    const kept = Object.fromEntries(
      Object.entries(get().updates).filter(([, info]) => !sources.includes(info.source))
    )
    set({ updates: prunePluginUpdates(mergePluginUpdates(kept, incoming), installed) })
  }

  return {
    updates: {},
    loadedFor: null,
    loading: false,
    error: null,

    refreshRegistryUpdates: async (client, installed, options = {}) => {
      const baseUrl = syncServer()
      const seq = ++refreshSeq
      set({ loading: true, error: null })
      const rows: StoreExt[] = []
      try {
        let page = 1
        let total = 0
        for (;;) {
          const res = await refreshRegistry(client, {
            page,
            pageSize: REGISTRY_PAGE_SIZE,
            force: options.force ?? false,
            githubProxy: options.githubProxy ?? ''
          })
          if (seq !== refreshSeq) return
          rows.push(...res.plugins.map(registryToStoreExt))
          total = res.total
          if (res.plugins.length === 0 || rows.length >= total) break
          page += 1
        }
        replaceSources(updatesFromStoreRows(rows, installed, options), installed, ['registry'])
        set({ loadedFor: baseUrl, loading: false })
      } catch (error) {
        if (seq !== refreshSeq) return
        set({ loading: false, error: error instanceof Error ? error.message : '检查更新失败' })
      }
    },

    applyStoreRows: (rows, installed, githubProxy) => {
      syncServer()
      set((state) => ({
        updates: prunePluginUpdates(
          mergePluginUpdates(state.updates, updatesFromStoreRows(rows, installed, { githubProxy })),
          installed
        )
      }))
    },

    applySelfUpdate: (id, version, installedVersion) => {
      syncServer()
      const incoming = selfPluginUpdate(id, version, installedVersion)
      set((state) => ({ updates: mergePluginUpdates(state.updates, incoming) }))
      return id in incoming
    },

    clearUpdate: (id) =>
      set((state) => {
        if (!(id in state.updates)) return state
        const updates = { ...state.updates }
        delete updates[id]
        return { updates }
      }),

    clearAll: () => set({ updates: {} }),

    reset: () => {
      refreshSeq += 1
      set({ updates: {}, loadedFor: null, loading: false, error: null })
    }
  }
})
