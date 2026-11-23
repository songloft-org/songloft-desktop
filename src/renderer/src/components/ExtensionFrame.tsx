import { pluginDisplayName, type JSPlugin } from '@shared/plugin'
import { ExtensionsPage } from '@/pages/ExtensionsPage'
import { PluginStore } from '@/pages/PluginStore'
import { useDisplayablePlugins, useExtensionRuntime, usePlugins } from '@/state/usePlugins'
import { useUi } from '@/state/useUi'
import { Icon } from './ui/Icon'
import { PluginSurface } from './PluginSurface'
import { Tooltip } from './ui/Tooltip'

/** 扩展侧栏里的一个小图标：正在出声的插件带一枚跳动的角标 */
function RailIcon({ plugin, active }: { plugin: JSPlugin; active: boolean }) {
  const navigate = useUi((state) => state.navigate)
  const runtime = useExtensionRuntime(plugin.entryPath)

  return (
    <Tooltip content={pluginDisplayName(plugin)}>
      <button
        className={`relative grid h-9 w-9 place-items-center rounded-lg border border-solid text-[11px] font-semibold transition-colors ${
          active
            ? 'border-accent-soft bg-accent-soft text-accent'
            : 'border-transparent text-ink-2 hover:bg-surface'
        }`}
        onClick={() => navigate({ name: 'plugin', entryPath: plugin.entryPath })}
      >
        <Icon name="i-puzzle" className="h-4 w-4" />
        {runtime.playing ? (
          <span className="absolute bottom-1 right-1 grid h-2 w-2 place-items-center rounded-full bg-accent">
            <i className="h-1 w-1 rounded-full bg-white" />
          </span>
        ) : null}
      </button>
    </Tooltip>
  )
}

/**
 * 扩展主框架：左侧窄栏（管理入口 + 已装扩展）+ 右侧内容面。
 *
 * ★ 三个内容面都**挂在 DOM 里**，只换可见性：插件 webview 一旦卸载，
 *   正在出声的那个扩展就被掐断了 —— 切去商店看一眼再回来，歌不该断。
 * ★ 管理 / 商店不是两条路由而是一条（`{name:'extensions', pane}`）：它们是同一节里的两层。
 */
export function ExtensionFrame() {
  const route = useUi((state) => state.extensionRoute)
  const navigate = useUi((state) => state.navigate)
  const plugins = useDisplayablePlugins()
  const load = usePlugins((state) => state.load)
  const loaded = usePlugins((state) => state.loaded)

  if (!loaded) {
    void load()
  }

  const manageActive = route.name === 'extensions' || (route.name === 'plugin' && false)

  return (
    <div className="flex h-full min-h-0">
      <aside className="bg-surface-2 border-line border-r flex w-[62px] flex-none flex-col items-center gap-1 overflow-y-auto px-2 py-3">
        <Tooltip content="插件管理">
          <button
            className={`grid h-9 w-9 place-items-center rounded-lg border border-solid transition-colors ${
              manageActive
                ? 'border-accent-soft bg-accent-soft text-accent'
                : 'border-transparent text-ink-2 hover:bg-surface'
            }`}
            onClick={() => navigate({ name: 'extensions', pane: 'manage' })}
          >
            <Icon name="i-sliders" className="h-4 w-4" />
          </button>
        </Tooltip>

        <div className="bg-line my-1 h-px w-6 flex-none" />

        {plugins.length === 0 ? (
          <div className="px-1 text-center text-[9px] leading-[1.5] text-ink-3">
            没有可显示的扩展
          </div>
        ) : (
          plugins.map((plugin) => (
            <RailIcon
              key={plugin.entryPath}
              plugin={plugin}
              active={route.name === 'plugin' && route.entryPath === plugin.entryPath}
            />
          ))
        )}
      </aside>

      <div className="relative min-w-0 flex-1">
        <div
          className="absolute inset-0 overflow-y-auto"
          data-hidden={route.name === 'plugin' || route.name === 'extensions' ? 'false' : 'true'}
          style={{
            visibility:
              route.name === 'extensions' || route.name === 'plugin' ? 'visible' : 'hidden'
          }}
        >
          {route.name === 'extensions' && route.pane === 'store' ? (
            <PluginStore />
          ) : (
            <ExtensionsPage />
          )}
        </div>

        {/* 插件内容面：全部挂载、按当前路由显示 —— 卸载会掐断正在出声的扩展 */}
        {plugins.map((plugin) => (
          <div key={plugin.entryPath} className="absolute inset-0">
            <PluginSurface
              plugin={plugin}
              visible={route.name === 'plugin' && route.entryPath === plugin.entryPath}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
