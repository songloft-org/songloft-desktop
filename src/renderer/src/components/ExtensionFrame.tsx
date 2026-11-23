import { useEffect } from 'react'

import { ExtensionsPage } from '@/pages/ExtensionsPage'
import { PluginStore } from '@/pages/PluginStore'
import { pluginFallbackHue } from '@shared/plugin'
import { useDisplayablePlugins, usePlugins } from '@/state/usePlugins'
import { useUi } from '@/state/useUi'
import { PluginSurface } from './PluginSurface'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/** 扩展侧栏导航项：与音乐模式 Sidebar 的 nav-item 同一套语言 */
const SIDE_NAV =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-[rgba(127,119,221,.07)] [&:hover:not(.active)]:text-ink [&_.icon]:h-[15px] [&_.icon]:w-[15px] cursor-pointer items-center text-ink-2 flex duration-[120ms] flex-none text-[11px] gap-[9px] px-[9px] py-[7px] rounded-md transition-all'

/** 状态点：运行中绿 / 异常红 / 停用灰 */
const DOT: Record<string, string> = {
  active: 'bg-[#3F9E80]',
  error: 'bg-danger',
  disabled: 'bg-ink-3'
}

/**
 * 扩展面的主体（标题栏由 ExtensionTopBar 负责）。
 *
 * ★ 左侧 150px 侧栏照原型：扩展管理 + 「已安装扩展」分组 + 每个扩展一行
 *   （首字母头像块 + 名称 + 状态点）。选中插件时侧栏保留，插件画布只占右侧。
 * ★ 管理 / 商店 / 插件三个内容面都常驻，只换可见性：webview 一旦卸载，
 *   正在出声的扩展就被掐断了（切去商店看一眼再回来，歌不该断）。
 */
export function ExtensionFrame() {
  const route = useUi((state) => state.extensionRoute)
  const navigate = useUi((state) => state.navigate)
  const plugins = useDisplayablePlugins()
  const loaded = usePlugins((state) => state.loaded)
  const load = usePlugins((state) => state.load)

  useEffect(() => {
    if (!loaded) void load()
  }, [loaded, load])

  const manageActive = route.name === 'extensions'
  const activeEntry = route.name === 'plugin' ? route.entryPath : null

  return (
    <div className="flex min-h-0 flex-1" data-pane="extensions">
      <aside className="ext-sidebar bg-surface-2 border-line border-r flex w-[150px] flex-none flex-col gap-0.5 overflow-hidden px-2.5 pb-2.5 pt-3">
        <button
          className={`nav-item ${SIDE_NAV}${manageActive ? ' active' : ''}`}
          data-ext-pane="manage"
          onClick={() => navigate({ name: 'extensions', pane: 'manage' })}
        >
          <Icon name="i-puzzle" />
          扩展管理
        </button>

        <div className="bg-line mx-[9px] mb-0 mt-2 h-[1px] flex-none" />

        <div className="side-group flex flex-none items-center justify-between gap-1.5 pb-[5px] pl-[9px] pr-1 pt-[11px] text-[10px] tracking-[.5px] text-ink-3">
          <span>已安装扩展</span>
          <span className="text-ink-3 opacity-70">{plugins.length}</span>
        </div>

        <div className="scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto">
          {plugins.map((plugin) => {
            const status =
              plugin.status === 'active'
                ? 'active'
                : plugin.status === 'error'
                  ? 'error'
                  : 'disabled'
            return (
              <Tooltip key={plugin.entryPath} content={`${plugin.name} · v${plugin.version}`}>
                <button
                  className={`nav-item ${SIDE_NAV} w-full text-left${activeEntry === plugin.entryPath ? ' active' : ''}`}
                  data-ext-pane={plugin.entryPath}
                  onClick={() => navigate({ name: 'plugin', entryPath: plugin.entryPath })}
                >
                  <span
                    className="grid h-[18px] w-[18px] flex-none place-items-center rounded-[5px] text-[9px] font-bold text-white"
                    style={{
                      background: `hsl(${pluginFallbackHue(plugin.entryPath || plugin.name)} 42% 56%)`
                    }}
                  >
                    {plugin.name.slice(0, 1)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{plugin.name}</span>
                  <span className={`${DOT[status]} h-[5px] w-[5px] flex-none rounded-full`} />
                </button>
              </Tooltip>
            )
          })}
          {plugins.length === 0 ? (
            <div className="px-[9px] py-1.5 text-[10px] leading-[1.55] text-ink-3">
              还没有可显示的扩展
            </div>
          ) : null}
        </div>
      </aside>

      <div className="relative min-w-0 flex-1">
        {/* 管理 / 商店：共用一层滚动，页头随内容滚走（原型 ExtensionsPane 的口径） */}
        <div
          className="absolute inset-0 px-4 pb-[6px]"
          style={{ visibility: activeEntry ? 'hidden' : 'visible' }}
        >
          <div className="ext-scroll -mr-4 flex h-full min-h-0 min-w-0 flex-col overflow-x-hidden overflow-y-auto pr-4">
            {route.name === 'extensions' && route.pane === 'store' ? (
              <PluginStore />
            ) : (
              <ExtensionsPage />
            )}
          </div>
        </div>

        {plugins.map((plugin) => (
          <div key={plugin.entryPath} className="absolute inset-0">
            <PluginSurface plugin={plugin} visible={activeEntry === plugin.entryPath} />
          </div>
        ))}
      </div>
    </div>
  )
}
