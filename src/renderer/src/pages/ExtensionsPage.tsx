import { useCallback } from 'react'

import { isDisplayable, pluginDisplayName, pluginTipText, type JSPlugin } from '@shared/plugin'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Icon } from '@/components/ui/Icon'
import { Tooltip } from '@/components/ui/Tooltip'
import { togglePlugin, uninstallPlugin } from '@/lib/plugin-actions'
import { orderOfInstalled, useOrderedPlugins, usePlugins } from '@/state/usePlugins'
import { useExtensionRuntime } from '@/state/usePlugins'
import { useUi } from '@/state/useUi'

/** 一行已装插件：名称 / 版本 / 状态 / 启停 / 打开 / 上移下移 / 卸载 */
function PluginRow({ plugin, index, total }: { plugin: JSPlugin; index: number; total: number }) {
  const navigate = useUi((state) => state.navigate)
  const setOrder = usePlugins((state) => state.setOrder)
  const runtime = useExtensionRuntime(plugin.entryPath)
  const enabled = plugin.status === 'active'
  const displayable = isDisplayable(plugin)

  const move = (delta: number) => {
    const ordered = usePlugins.getState().plugins
    const order = orderOfInstalled(ordered)
    const from = order.indexOf(plugin.entryPath)
    const to = from + delta
    if (from < 0 || to < 0 || to >= order.length) return
    const next = [...order]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    void setOrder(next)
  }

  return (
    <div className="ext-row group flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-surface-2">
      <div className="relative grid h-[30px] w-[30px] flex-none place-items-center rounded-[7px] bg-accent-soft text-accent">
        <Icon name="i-puzzle" className="h-3.5 w-3.5" />
        {runtime.playing ? (
          <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-solid border-surface bg-accent" />
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[11.5px] font-semibold text-ink">
          {pluginDisplayName(plugin)}
        </span>
        <span className="truncate text-[10px] text-ink-3">
          v{plugin.version} · {plugin.entryPath}
          {plugin.status === 'error' ? ' · 加载出错' : ''}
        </span>
      </div>

      {!displayable ? (
        <Tooltip content={pluginTipText(plugin)}>
          <span className="ext-badge warn shrink-0">不可显示</span>
        </Tooltip>
      ) : null}

      <button className="btn-soft sm" onClick={() => move(-1)} disabled={index === 0}>
        上移
      </button>
      <button className="btn-soft sm" onClick={() => move(1)} disabled={index === total - 1}>
        下移
      </button>

      <button
        className={`rsm-sw shrink-0 ${enabled ? 'on' : ''}`}
        role="switch"
        aria-checked={enabled}
        aria-label={enabled ? '停用' : '启用'}
        onClick={() => togglePlugin(plugin, !enabled)}
      />

      <button
        className="btn-soft sm"
        disabled={!enabled || !displayable}
        onClick={() => navigate({ name: 'plugin', entryPath: plugin.entryPath })}
      >
        打开
      </button>
      <button className="btn-danger sm" onClick={() => void uninstallPlugin(plugin)}>
        卸载
      </button>
    </div>
  )
}

/**
 * 插件管理：已装插件的启停、顺序、打开与卸载。
 *
 * ★ 顺序就是扩展侧栏那一份（同一个 order 键 = entryPath），在这里上下移，
 *   左侧那排图标立刻跟着换位置 —— 两边读的是同一份事实。
 * ★ 商店只能从这里右上角进（侧栏与标题栏都没有入口）：它是「管理」下面的一层。
 */
export function ExtensionsPage() {
  const plugins = useOrderedPlugins()
  const loading = usePlugins((state) => state.loading)
  const error = usePlugins((state) => state.error)
  const load = usePlugins((state) => state.load)
  const navigate = useUi((state) => state.navigate)

  const reload = useCallback(() => void load(), [load])

  return (
    <div className="flex min-h-full flex-col gap-3 px-5 pb-4 pt-4">
      <PageHeader
        title="插件管理"
        subtitle={`${plugins.length} 个已装扩展 · 顺序即左侧扩展栏的顺序`}
        actions={
          <>
            <button className="btn-soft" onClick={reload}>
              <Icon name="i-refresh" className="h-3 w-3" />
              刷新
            </button>
            <button
              className="btn-solid"
              onClick={() => navigate({ name: 'extensions', pane: 'store' })}
            >
              <Icon name="i-store" className="h-3 w-3" />
              插件商店
            </button>
          </>
        }
      />

      {error ? <div className="text-[10px] text-danger">{error}</div> : null}

      {plugins.length === 0 ? (
        <EmptyState
          icon="i-puzzle"
          title={loading ? '正在读取已装插件…' : '还没有安装任何插件'}
          description="插件装在后端上，按 entryPath 挂在 /api/v1/jsplugin/ 下。去插件商店看看，或者在后端手动上传一个。"
          action={
            <button
              className="btn-soft mt-2"
              onClick={() => navigate({ name: 'extensions', pane: 'store' })}
            >
              打开插件商店
            </button>
          }
        />
      ) : (
        <div className="ext-list rounded-[10px] border border-solid border-line p-0.5">
          {plugins.map((plugin, index) => (
            <PluginRow
              key={plugin.entryPath}
              plugin={plugin}
              index={index}
              total={plugins.length}
            />
          ))}
        </div>
      )}
    </div>
  )
}
