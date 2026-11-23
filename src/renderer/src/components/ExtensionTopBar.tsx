import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { pluginFallbackHue } from '@shared/plugin'
import { useDisplayablePlugins } from '@/state/usePlugins'
import { useUi } from '@/state/useUi'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/** tab 与折叠菜单项：与原型 ExtendedMode 的 NAV_TAB / MENU_ROW 同一份类串 */
const NAV_TAB =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-surface-2 [&:hover:not(.active)]:text-ink flex flex-none items-center gap-1.5 h-7 whitespace-nowrap px-2 rounded-md text-[11px] text-ink-2 transition-all duration-[120ms]'

const MENU_ROW =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold items-center flex gap-2 text-[11px] text-ink-2 px-1.5 py-[7px] rounded-md hover:bg-surface-2 hover:text-ink transition-colors duration-[120ms] w-full text-left'

/** tab 带内相邻 tab 的间距（与容器 gap-1 一致，量测累加用） */
const TAB_GAP = 4
/** tab 带右缘呼吸空隙：最后一个可见 tab 不顶着 overflow 按钮的边界 */
const TAB_EDGE_PAD = 8

/**
 * 扩展模式的标题栏（原型 ExtendedMode 的顶栏）。
 *
 * ★ 与音乐模式顶栏**不是同一个组合**：这里没有搜索、没有换肤、没有设置、没有迷你按钮，
 *   只有「品牌 + 音乐/扩展分段 + 扩展管理 + 扩展 tab 带 + 折叠菜单 + 窗口钮」。
 *   所以它不能复用 TitleBar，而是另起一个（两者只共享窗口钮那几个调用）。
 * ★ tab 带的空间量测照原型：全部渲染、超出的只 `visibility: hidden` ——
 *   宽度不随 fitCount 变化，ResizeObserver 才不会自己把自己量成 0。
 */
export function ExtensionTopBar() {
  const surface = useUi((state) => state.surface)
  const showSurface = useUi((state) => state.showSurface)
  const extensionRoute = useUi((state) => state.extensionRoute)
  const navigate = useUi((state) => state.navigate)
  const plugins = useDisplayablePlugins()
  const [menuOpen, setMenuOpen] = useState(false)
  const [fitCount, setFitCount] = useState<number | null>(null)
  const [maximized, setMaximized] = useState(false)
  const tabsRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const ovBtnRef = useRef<HTMLButtonElement>(null)

  // tab 候选：按用户顺序（useDisplayablePlugins 已经过滤停用项并排好）
  const tabExts = useMemo(() => plugins, [plugins])
  const visibleIds = useMemo(
    () =>
      new Set((fitCount == null ? tabExts : tabExts.slice(0, fitCount)).map((e) => e.entryPath)),
    [tabExts, fitCount]
  )
  const menuExts = useMemo(
    () => tabExts.filter((e) => !visibleIds.has(e.entryPath)),
    [tabExts, visibleIds]
  )

  const measureFit = useCallback(() => {
    const wrap = tabsRef.current
    if (!wrap) return
    const tabs = Array.from(wrap.querySelectorAll<HTMLElement>('[data-tab]'))
    if (tabs.length === 0) {
      setFitCount(0)
      return
    }
    const avail = wrap.clientWidth - TAB_EDGE_PAD
    let sum = 0
    let count = 0
    for (const tab of tabs) {
      const width = tab.offsetWidth + (count > 0 ? TAB_GAP : 0)
      if (sum + width > avail) break
      sum += width
      count += 1
    }
    setFitCount(count)
  }, [])

  useLayoutEffect(() => {
    measureFit()
    const wrap = tabsRef.current
    if (!wrap || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measureFit)
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [measureFit, tabExts])

  // 点菜单外 / Esc 收起
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (menuRef.current?.contains(target)) return
      if (ovBtnRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  // 窗口最大化状态：只影响关闭钮的观感与后续布局，与主窗口那份各自订阅各自的窗口
  useEffect(() => {
    let alive = true
    void window.songloft.window.getState().then((state) => {
      if (alive) setMaximized(state.maximized)
    })
    const off = window.songloft.on.windowState((state) => setMaximized(state.maximized))
    return () => {
      alive = false
      off()
    }
  }, [])

  const manageActive = extensionRoute.name === 'extensions'
  const activeEntry = extensionRoute.name === 'plugin' ? extensionRoute.entryPath : null

  const openPlugin = (entryPath: string) => {
    setMenuOpen(false)
    navigate({ name: 'plugin', entryPath })
  }

  return (
    <div className="win-topbar bg-surface border-line border-b flex h-11 flex-none items-center gap-3.5 px-3.5 py-0">
      <div className="brand-mark bg-[image:var(--logo-url)] bg-center bg-contain bg-no-repeat h-5 w-5 flex-none" />
      <div className="win-logo flex items-center gap-2 whitespace-nowrap text-[12px] font-semibold text-ink">
        SONGLOFT
      </div>

      {/* 形态切换：与音乐模式同一组样式，只是「扩展」这一侧是选中态 */}
      <div className="segment bg-surface-2 border-line border-solid border flex items-center gap-0.5 rounded-[7px] p-0.5 [&_button.active]:bg-surface [&_button.active]:font-semibold [&_button.active]:text-accent [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:whitespace-nowrap [&_button]:rounded-[5px] [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:text-[11px] [&_button]:text-ink-3">
        <button onClick={() => showSurface('native')}>← 音乐</button>
        <button className={surface === 'extensions' ? 'active' : ''}>扩展</button>
      </div>

      <div className="flex min-w-0 flex-1 items-center gap-1">
        <Tooltip content="扩展管理">
          <button
            className={`${NAV_TAB}${manageActive ? ' active' : ''}`}
            aria-label="扩展管理"
            onClick={() => navigate({ name: 'extensions', pane: 'manage' })}
          >
            <span className="bg-surface-2 grid h-[18px] w-[18px] flex-none place-items-center rounded-[5px] text-ink-2">
              <Icon name="i-puzzle" className="h-[12px] w-[12px]" />
            </span>
            <span className="truncate">扩展管理</span>
          </button>
        </Tooltip>

        <div ref={tabsRef} className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
          {tabExts.map((plugin, index) => (
            <Tooltip key={plugin.entryPath} content={`${plugin.name} · v${plugin.version}`}>
              <button
                data-tab
                className={`${NAV_TAB}${activeEntry === plugin.entryPath ? ' active' : ''}`}
                style={fitCount != null && index >= fitCount ? { visibility: 'hidden' } : undefined}
                onClick={() => openPlugin(plugin.entryPath)}
              >
                <span
                  className="grid h-[18px] w-[18px] flex-none place-items-center rounded-[5px] text-[9px] font-bold text-white"
                  style={{
                    background: `hsl(${pluginFallbackHue(plugin.entryPath || plugin.name)} 42% 56%)`
                  }}
                >
                  {plugin.name.slice(0, 1)}
                </span>
                <span className="truncate">{plugin.name}</span>
              </button>
            </Tooltip>
          ))}
        </div>
      </div>

      <div className="relative">
        <Tooltip content="更多扩展">
          <button
            ref={ovBtnRef}
            className="flex h-6.5 w-6.5 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink"
            onClick={(event) => {
              event.stopPropagation()
              setMenuOpen((open) => !open)
            }}
          >
            <Icon name="i-menu" className="h-[15px] w-[15px]" />
          </button>
        </Tooltip>
        <div
          ref={menuRef}
          className="bg-surface border-line border-solid border absolute right-0 top-8.5 z-20 flex w-[250px] flex-col rounded-[10px] p-2.5 shadow-[var(--shadow)]"
          style={{ display: menuOpen ? undefined : 'none' }}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
            {menuExts.map((plugin) => (
              <button
                key={plugin.entryPath}
                className={`${MENU_ROW}${activeEntry === plugin.entryPath ? ' active' : ''}`}
                onClick={() => openPlugin(plugin.entryPath)}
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
              </button>
            ))}
            {menuExts.length === 0 ? (
              <div className="px-1.5 py-2 text-[10.5px] text-ink-3">扩展都已显示在标题栏</div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="win-ctrls ml-0.5 flex items-center gap-0.5 [&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-[5px] [&_button]:text-ink-2 [&_button]:w-6">
        <Tooltip content="最小化">
          <button onClick={() => void window.songloft.window.minimize()}>
            <Icon name="i-min" />
          </button>
        </Tooltip>
        <Tooltip content={maximized ? '还原' : '最大化'}>
          <button onClick={() => void window.songloft.window.toggleMaximize()}>
            <Icon name={maximized ? 'i-restore' : 'i-max'} />
          </button>
        </Tooltip>
        <Tooltip content="关闭">
          <button className="close" onClick={() => void window.songloft.window.close()}>
            <Icon name="i-close" />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}
