import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ExtensionsPane, type ExtView } from './ExtensionsPane'
import type { InstalledExt } from '@/lib/extensions'
import { pluginToInstalledExt } from '@/lib/plugin-view'
import { togglePlugin } from '@/lib/plugin-actions'
import { useOrderedPlugins, usePlugins } from '@/state/usePlugins'
import { useAuth } from '@/state/useAuth'
import { toast } from '@/state/useToasts'
import {
  checkPluginUpdate,
  cleanupPluginStorage,
  updateAllPlugins,
  updatePlugin,
  uploadPlugin
} from '@/api/plugins'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const PCARD =
  'pcard [&_.pcard-tag]:text-ink-3 [&_.pcard-tag]:text-[9px] [&_.pcard-tag]:absolute [&_.pcard-tag]:right-2.5 [&_.pcard-tag]:top-2 [&_h4]:text-ink-2 [&_h4]:text-[11px] [&_h4]:font-semibold [&_h4]:mb-3 bg-surface border-line border-solid border p-3.5 relative rounded-[10px] shadow-[0_2px_8px_rgba(40,35,80,.05)]'

/** 标题栏扩展 tab：tone 字母头像 + 名称；active 用 accent-soft 底（与侧栏 nav-item 同语言） */
const NAV_TAB =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-surface-2 [&:hover:not(.active)]:text-ink flex flex-none items-center gap-1.5 h-7 whitespace-nowrap px-2 rounded-md text-[11px] text-ink-2 transition-all duration-[120ms]'

/** 折叠菜单里的扩展行：图标 + 名称（沿用原 plug-row 的间距语言） */
const MENU_ROW =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold items-center flex gap-2 text-[11px] text-ink-2 px-1.5 py-[7px] rounded-md hover:bg-surface-2 hover:text-ink transition-colors duration-[120ms] w-full text-left'

/** 扩展侧栏导航项：与音乐模式 Sidebar 的 NAV 同款（accent-soft active + 同款 hover） */
const SIDE_NAV =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-[rgba(127,119,221,.07)] [&:hover:not(.active)]:text-ink [&_.icon]:h-[15px] [&_.icon]:w-[15px] cursor-pointer items-center text-ink-2 flex duration-[120ms] flex-none text-[11px] gap-[9px] px-[9px] py-[7px] rounded-md transition-all'

/** 侧栏状态点：运行中绿 / 异常红 / 停用灰（取主题 token，换肤跟随） */
const DOT_CLS: Record<InstalledExt['status'], string> = {
  active: 'bg-[#3F9E80]',
  error: 'bg-danger',
  disabled: 'bg-ink-3'
}

/** 扩展模式队列示例条目（原稿硬编码文案；「山海 · 草东」为原稿缩写，与数据集 artist 全称不一致，故不接数据避免漂移） */
const QUEUE_ROWS = [
  { num: '1', qt: '夜航星 · 不才', dur: '04:32' },
  { num: '2', qt: '山海 · 草东', dur: '04:41' }
]

const SCENES = ['原声', '现场', '低音增强', '人声']

/** tab 带内相邻 tab 的间距（与容器 gap-1 一致，量测累加用） */
const TAB_GAP = 4
/** tab 带右缘呼吸空隙：最后一个可见 tab 不顶着 overflow 按钮的边界 */
const TAB_EDGE_PAD = 8

const STATUS_TIP: Record<InstalledExt['status'], string> = {
  active: '运行中',
  error: '运行异常',
  disabled: '已停用'
}

/** tab 显示优先级：常驻(0) > 运行中(1) > 异常/停用(2)。数值越小越靠前，
 *  空间不足时从队尾（低优先级）开始收纳进折叠菜单 */
const navRank = (e: InstalledExt) => (e.pinned ? 0 : e.status === 'active' ? 1 : 2)

export function ExtendedMode({
  active = false,
  onGotoNormal,
  view,
  onView
}: {
  /** 扩展面当前是否可见：只有可见时才拉插件列表（登录前/音乐模式不发请求） */
  active?: boolean
  onGotoNormal?: () => void
  /** 扩展页视图记忆：由调用方持有，跨屏切换后仍落在上次打开的管理/商店 */
  view?: ExtView
  onView?: (v: ExtView) => void
}) {
  // 溢出菜单默认收起：点 ⋯ 展开
  const [menuOpen, setMenuOpen] = useState(false)
  const [playing, setPlaying] = useState(false)
  // 当前页：'manage' = 扩展管理/商店，其余 = 已装扩展 id（画布由它提供）
  const [sel, setSel] = useState<'manage' | string>('manage')
  // 选中来源：侧栏点 = 管理页内预览（留侧栏，画布只在右侧）；标题栏 tab / 折叠菜单点 = 插件
  // 独立页（收起侧栏，画布占满标题栏下方全部区域）。管理页恒留侧栏，不受来源影响
  const [selFrom, setSelFrom] = useState<'manage' | 'sidebar' | 'topbar'>('manage')
  const showSidebar = sel === 'manage' || selFrom === 'sidebar'
  // 标题栏 active 跟随「来源」而非 sel：侧栏点扩展只是管理页内预览，管理 tab 保持高亮；
  // 只有标题栏 tab / 折叠菜单选中，才把高亮让给对应扩展 tab
  const manageTabActive = sel === 'manage' || selFrom === 'sidebar'
  const extTabActive = (id: string) => selFrom === 'topbar' && sel === id
  const selectExt = (id: string, from: 'sidebar' | 'topbar') => {
    setSel(id)
    setSelFrom(from)
  }
  const selectManage = () => {
    setSel('manage')
    setSelFrom('manage')
    onView?.('manage')
  }
  // ── 已装扩展：唯一事实源是 usePlugins（/jsplugins + plugin-order + keep-alive）。
  // 这里只派生 UI 需要的三份本地状态：导航栏显示偏好、更新检查结果、以及适配后的展示行。
  const plugins = useOrderedPlugins()
  const keepAlive = usePlugins((s) => s.keepAlive)
  const storeLoading = usePlugins((s) => s.loading)
  const storeError = usePlugins((s) => s.error)
  const [hiddenNav, setHiddenNav] = useState<ReadonlySet<string>>(() => new Set())
  const [updates, setUpdates] = useState<Record<number, string>>({})
  const client = useAuth((s) => s.client)
  const authStatus = useAuth((s) => s.status)
  const loading = storeLoading || (authStatus === 'booting' && active)
  const error = authStatus === 'unauthenticated' && !client ? '尚未连接服务器' : storeError

  const load = useCallback(async () => {
    if (!useAuth.getState().client) return
    try {
      await usePlugins.getState().load()
    } catch {
      // store 已保存 error，界面据此渲染重试入口
    }
  }, [])
  useEffect(() => {
    if (active && client) void load()
  }, [active, client, load])

  const exts = useMemo(
    () =>
      plugins.map((p) =>
        pluginToInstalledExt(p, {
          pinned: keepAlive.includes(p.entryPath),
          showInNav: !hiddenNav.has(p.entryPath),
          update: updates[p.id]
        })
      ),
    [plugins, keepAlive, hiddenNav, updates]
  )

  const pluginById = (id: string) => plugins.find((p) => String(p.id) === id) ?? null
  const onToggle = (id: string, enabled: boolean) => {
    const p = pluginById(id)
    if (p) togglePlugin(p, enabled)
  }
  const onToggleNav = (id: string) => {
    const p = pluginById(id)
    if (!p) return
    setHiddenNav((prev) => {
      const next = new Set(prev)
      if (next.has(p.entryPath)) next.delete(p.entryPath)
      else next.add(p.entryPath)
      return next
    })
  }
  const onTogglePin = (id: string) => {
    const p = pluginById(id)
    if (!p) return
    void usePlugins
      .getState()
      .setKeepAlive(p.entryPath, !keepAlive.includes(p.entryPath))
      .catch((e: unknown) =>
        toast('常驻设置失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  const onMove = (from: number, to: number) => {
    const next = plugins.map((p) => p.entryPath)
    const [moved] = next.splice(from, 1)
    if (!moved) return
    next.splice(to, 0, moved)
    void usePlugins
      .getState()
      .setOrder(next)
      .catch((e: unknown) =>
        toast('排序保存失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  const onCheckUpdate = (id: string) => {
    const p = pluginById(id)
    const api = useAuth.getState().client
    if (!p || !api) return
    void checkPluginUpdate(api, p.id)
      .then((res) => {
        if (res.hasUpdate) {
          setUpdates((prev) => ({ ...prev, [p.id]: res.remoteVersion }))
          toast(`「${p.name}」有新版 v${res.remoteVersion}`)
        } else {
          toast(`「${p.name}」已是最新版`)
        }
      })
      .catch((e: unknown) =>
        toast('检查更新失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  const onUpdate = (id: string) => {
    const p = pluginById(id)
    const api = useAuth.getState().client
    if (!p || !api) return
    void updatePlugin(api, p.id)
      .then((updated) => {
        usePlugins.getState().applyUpdated(updated)
        setUpdates((prev) => {
          const next = { ...prev }
          delete next[p.id]
          return next
        })
        toast(`「${p.name}」已更新至 v${updated.version}`, 'success')
      })
      .catch((e: unknown) => toast('更新失败', 'error', e instanceof Error ? e.message : undefined))
  }
  const onUpdateAll = () => {
    const api = useAuth.getState().client
    if (!api) return
    void updateAllPlugins(api)
      .then((res) => {
        toast(`已更新 ${res.updated} 个扩展，跳过 ${res.skipped} 个`, 'success')
        setUpdates({})
        return load()
      })
      .catch((e: unknown) =>
        toast('批量更新失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  const onUninstall = (id: string) => {
    const p = pluginById(id)
    if (!p) return
    // 确认已在 ExtensionsManage 里问过，这里直接执行（plugin-actions.uninstallPlugin
    // 自带一次确认，不能再用，否则用户被问两遍）
    void usePlugins
      .getState()
      .remove(p.id)
      .then(
        () => toast(`已卸载「${p.name}」`, 'success'),
        (e: unknown) => toast('卸载失败', 'error', e instanceof Error ? e.message : undefined)
      )
  }
  const onUpload = (file: File) => {
    const api = useAuth.getState().client
    if (!api) return
    void uploadPlugin(api, file)
      .then((res) => {
        if (res.success > 0) toast(`已安装 ${res.success} 个扩展包`, 'success')
        if (res.failed > 0)
          toast(
            `${res.failed} 个扩展包安装失败`,
            'error',
            res.results.find((r) => !r.success)?.error
          )
        return load()
      })
      .catch((e: unknown) => toast('上传失败', 'error', e instanceof Error ? e.message : undefined))
  }
  const onCleanup = () => {
    const api = useAuth.getState().client
    if (!api) return
    void cleanupPluginStorage(api)
      .then((res) => toast(res.message || `已清理 ${res.cleaned} 个残留`, 'success'))
      .catch((e: unknown) => toast('清理失败', 'error', e instanceof Error ? e.message : undefined))
  }

  // 标题栏能放下几个 tab：null = 尚未量测（layout effect 里量，首帧不闪）；
  // tab 全量渲染、超出 fitCount 的只 visibility 藏显——宽度不随 fitCount 变化，量测不震荡
  const [fitCount, setFitCount] = useState<number | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const tabsRef = useRef<HTMLDivElement | null>(null)
  const ovBtnRef = useRef<HTMLButtonElement | null>(null)

  // tab 候选（勾了「显示在导航栏」的扩展）：按 navRank 排优先级，同级保持已装顺序（sort 稳定）
  const tabExts = useMemo(
    () => exts.filter((e) => e.showInNav !== false).sort((a, b) => navRank(a) - navRank(b)),
    [exts]
  )
  const visibleIds = useMemo(
    () => new Set((fitCount == null ? tabExts : tabExts.slice(0, fitCount)).map((e) => e.id)),
    [tabExts, fitCount]
  )
  // 折叠菜单的扩展区：没勾「显示在导航栏」的 + 勾了但标题栏放不下的，同样按 navRank 排
  const menuExts = useMemo(
    () => exts.filter((e) => !visibleIds.has(e.id)).sort((a, b) => navRank(a) - navRank(b)),
    [exts, visibleIds]
  )

  /** 量 tab 带能放几个：容器可用宽逐个累加 tab 宽 + 间距，第一个塞不下的开始全部收纳。
   *  只 break 不跳选——低优先级 tab 不能插队到高优先级前面（收纳顺序跟随显示优先级） */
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
    let n = 0
    for (const t of tabs) {
      const w = t.offsetWidth + (n > 0 ? TAB_GAP : 0)
      if (sum + w > avail) break
      sum += w
      n += 1
    }
    setFitCount(n)
  }, [])

  // tab 带尺寸变化（窗体缩放）或候选集变化（开关「显示在导航栏」）都重测；
  // useLayoutEffect 保证量测发生在首帧绘制前，看不到超宽的中间态
  useLayoutEffect(() => {
    measureFit()
    const wrap = tabsRef.current
    if (!wrap || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measureFit)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [measureFit, tabExts])

  const fitOverflowMenu = useCallback(() => {
    const menu = menuRef.current
    if (!menu) return
    const win = menu.closest('.win') as HTMLElement | null
    if (!win) return
    const h = win.getBoundingClientRect().height
    if (h) menu.style.maxHeight = Math.round(h * 0.8) + 'px'
  }, [])

  useEffect(() => {
    fitOverflowMenu()
    window.addEventListener('resize', fitOverflowMenu)
    return () => window.removeEventListener('resize', fitOverflowMenu)
  }, [fitOverflowMenu])

  const toggleMenu = () => {
    fitOverflowMenu()
    setMenuOpen((v) => !v)
  }

  // 菜单开着时点其它任意区域就收回：pointerdown 捕获阶段监听。落点在菜单内交给
  // 菜单项自己的 onClick；在 ⋯ 按钮上则跳过——按钮 click 自己 toggle，避免二次翻转
  useEffect(() => {
    if (!menuOpen) return
    const onDocDown = (ev: PointerEvent) => {
      const t = ev.target as Node
      if (menuRef.current?.contains(t)) return
      if (ovBtnRef.current?.contains(t)) return
      setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onDocDown, true)
    return () => document.removeEventListener('pointerdown', onDocDown, true)
  }, [menuOpen])

  return (
    // ★ 原型这里自己画的是整张 .win 卡片（设计稿里一屏一个窗体）；
    //   真实应用外面已经有一层 .win，所以只留「铺满内容面」的职责。
    <div className="bg-surface flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="win-topbar titlebar items-center bg-surface border-line border-b flex gap-3.5 h-11 relative px-3.5 py-0">
        <div className="brand-mark bg-[image:var(--logo-url)] bg-center bg-no-repeat bg-contain flex-none h-5 w-5"></div>
        <div className="win-logo items-center flex text-[12px] font-semibold gap-2 whitespace-nowrap">
          SONGLOFT
        </div>
        {/* 形态切换：标题栏左侧 */}
        <div className="segment [&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-[11px] [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-[5px] [&_button]:whitespace-nowrap items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-[7px]">
          <button onClick={() => onGotoNormal?.()}>← 音乐</button>
          <button className="active">扩展</button>
        </div>
        {/* 扩展管理入口 + 扩展 tab 带：同组呈现（gap-1），紧跟 segment 右侧。
            管理入口用与其他扩展 tab 同款的 NAV_TAB（18px 图标盒 + 名称）；
            不挂 data-tab，不参与溢出收纳量测，始终可见 */}
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <Tooltip content="扩展管理">
            <button
              className={`${NAV_TAB}${manageTabActive ? ' active' : ''}`}
              aria-label="扩展管理"
              onClick={() => {
                setMenuOpen(false)
                selectManage()
              }}
            >
              <span className="bg-surface-2 flex-none grid h-[18px] w-[18px] place-items-center rounded-[5px] text-ink-2">
                <Icon name="i-puzzle" className="h-[12px] w-[12px]" />
              </span>
              <span className="truncate">扩展管理</span>
            </button>
          </Tooltip>
          {/* 扩展 tab 带：勾了「显示在导航栏」的扩展直接进标题栏（含图标），按
              常驻 > 运行中 > 异常/停用排优先级；放不下的从队尾整体收进右侧折叠菜单。
              tab 全量渲染、超出 fitCount 的只 visibility 藏显——布局宽度不随 fitCount
              变化，ResizeObserver 重测不会震荡 */}
          <div
            ref={tabsRef}
            className="tab-strip flex min-w-0 flex-1 items-center gap-1 overflow-hidden"
          >
            {tabExts.map((e, i) => (
              <Tooltip key={e.id} content={`${e.name} · v${e.version} · ${STATUS_TIP[e.status]}`}>
                <button
                  data-tab
                  className={`${NAV_TAB}${extTabActive(e.id) ? ' active' : ''}`}
                  style={fitCount != null && i >= fitCount ? { visibility: 'hidden' } : undefined}
                  onClick={() => selectExt(e.id, 'topbar')}
                >
                  <span
                    className={`${e.tone} flex-none grid h-[18px] w-[18px] place-items-center rounded-[5px] text-[9px] font-bold text-white`}
                  >
                    {e.name.slice(0, 1)}
                  </span>
                  <span className="truncate">{e.name}</span>
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
        {/* 更多按钮：ghost 三横（i-menu），无底无边框；规格沿用音乐模式 icon 钮
            （26×26、rounded-md、15px 图标、hover surface-2 + ink），间距吃顶栏原生 gap-3.5 */}
        <div className="overflow-wrap relative">
          <Tooltip content="更多扩展">
            <button
              ref={ovBtnRef}
              className="overflow-btn flex h-6.5 w-6.5 items-center justify-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink"
              onClick={(e) => {
                e.stopPropagation()
                toggleMenu()
              }}
            >
              <Icon name="i-menu" className="h-[15px] w-[15px]" />
            </button>
          </Tooltip>
          {/* 折叠菜单：只收标题栏放不下的扩展（图标 + 名称）；扩展管理入口已提升为
              segment 右侧的独立图标按钮 */}
          <div
            ref={menuRef}
            className="overflow-menu bg-surface border-line border-solid border flex flex-col p-2.5 absolute rounded-[10px] right-0 shadow-[var(--shadow)] top-8.5 w-[250px] z-20"
            style={{ display: menuOpen ? undefined : 'none' }}
          >
            <div className="plug-list flex flex-1 flex-col gap-0.5 min-h-0 overflow-x-hidden overflow-y-auto [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-button]:h-0 [&::-webkit-scrollbar-button]:w-0 [&::-webkit-scrollbar-thumb]:bg-line [&::-webkit-scrollbar-thumb]:rounded-[3px] [&::-webkit-scrollbar]:w-[5px]">
              {menuExts.map((e) => (
                <Tooltip key={e.id} content={`${e.name} · v${e.version} · ${STATUS_TIP[e.status]}`}>
                  <button
                    className={`${MENU_ROW}${extTabActive(e.id) ? ' active' : ''}`}
                    onClick={() => {
                      setMenuOpen(false)
                      selectExt(e.id, 'topbar')
                    }}
                  >
                    <span
                      className={`${e.tone} flex-none grid h-[18px] w-[18px] place-items-center rounded-[5px] text-[9px] font-bold text-white`}
                    >
                      {e.name.slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  </button>
                </Tooltip>
              ))}
              {menuExts.length === 0 ? (
                <div className="text-ink-3 px-1.5 py-2 text-[10.5px]">扩展都已显示在标题栏</div>
              ) : null}
            </div>
          </div>
        </div>
        {/* 扩展模式：搜索栏 / 换肤 / 设置 / 迷你播放器均不显示，顶栏只留扩展 tab 带 + 窗口按钮 */}
        <div className="win-ctrls [&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:text-ink-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-[5px] [&_button]:w-6 items-center flex gap-0.5 ml-0.5">
          <Tooltip content="最小化">
            <button onClick={() => void window.songloft.window.minimize()}>
              <Icon name="i-min" />
            </button>
          </Tooltip>
          <Tooltip content="最大化">
            <button onClick={() => void window.songloft.window.toggleMaximize()}>
              <Icon name="i-max" />
            </button>
          </Tooltip>
          <Tooltip content="关闭">
            <button className="close" onClick={() => void window.songloft.window.close()}>
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>
      </div>
      {/* 内容主体：侧栏沿用音乐模式 Sidebar 规格（150px / surface-2 / 右描边），随来源显隐——
          管理页恒显示；标题栏 tab / 折叠菜单选中插件时收起，画布占满标题栏下方全部区域；
          侧栏选中时保留，画布只在右侧。标题栏 tab 与侧栏共用 exts 受控数据。
          高度与音乐模式窗体对齐：音乐 = 顶栏 44 + 内容 430 + 播放条 57（ctrl-row 56 +
          border-t 1）= 531；扩展模式没有播放条，430 + 57 并入内容区（487），不跳变 */}
      <div className="flex min-h-0 flex-1">
        {showSidebar ? (
          <aside className="ext-sidebar bg-surface-2 border-line border-r flex flex-none flex-col gap-0.5 overflow-hidden pb-2.5 pt-3 px-2.5 w-[150px]">
            <button
              className={`nav-item ${SIDE_NAV}${sel === 'manage' ? ' active' : ''}`}
              data-ext-pane="manage"
              onClick={selectManage}
            >
              <Icon name="i-puzzle" />
              扩展管理
            </button>
            <div className="bg-line flex-none h-[1px] mb-0 mt-2 mx-[9px]"></div>
            <div className="side-group items-center text-ink-3 flex flex-none text-[10px] gap-1.5 justify-between tracking-[.5px] pb-[5px] pl-[9px] pr-1 pt-[11px]">
              <span>已安装扩展</span>
              <span className="text-ink-3 opacity-70">{exts.length}</span>
            </div>
            <div className="side-list [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-button]:h-0 [&::-webkit-scrollbar-button]:w-0 [&::-webkit-scrollbar-thumb]:bg-clip-padding-box [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-0.5 [&::-webkit-scrollbar-thumb]:duration-[180ms] [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:transition-[background] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-[7px] flex flex-1 flex-col gap-0.5 hover:[&::-webkit-scrollbar-thumb]:bg-[rgba(120,115,140,.34)] hover:[&::-webkit-scrollbar-track]:bg-[rgba(120,115,140,.08)] -mr-2.5 min-h-0 overflow-x-hidden overflow-y-auto pr-0 [scrollbar-color:transparent_transparent] [scrollbar-width:thin]">
              {exts.map((e) => (
                <Tooltip key={e.id} content={`${e.name} · v${e.version} · ${STATUS_TIP[e.status]}`}>
                  <button
                    className={`nav-item ${SIDE_NAV} w-full text-left${sel === e.id ? ' active' : ''}`}
                    data-ext-pane={e.id}
                    onClick={() => selectExt(e.id, 'sidebar')}
                  >
                    <span
                      className={`${e.tone} flex-none grid h-[18px] w-[18px] place-items-center rounded-[5px] text-[9px] font-bold text-white`}
                    >
                      {e.name.slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{e.name}</span>
                    <span
                      className={`${DOT_CLS[e.status]} h-[5px] w-[5px] flex-none rounded-full`}
                    ></span>
                  </button>
                </Tooltip>
              ))}
            </div>
          </aside>
        ) : null}
        {sel === 'manage' ? (
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden px-4 pb-[6px]">
            <ExtensionsPane
              view={view ?? 'manage'}
              onView={onView ?? (() => {})}
              exts={exts}
              loading={loading}
              error={error}
              onToggle={onToggle}
              onToggleNav={onToggleNav}
              onTogglePin={onTogglePin}
              onMove={onMove}
              onCheckUpdate={onCheckUpdate}
              onUpdate={onUpdate}
              onUpdateAll={onUpdateAll}
              onUninstall={onUninstall}
              onUpload={onUpload}
              onRefresh={() => void load()}
              onCleanup={onCleanup}
            />
          </div>
        ) : (
          <div
            className="min-w-0 flex-1"
            style={{ padding: '18px 18px 20px', background: 'var(--color-surface-2)' }}
          >
            <div className="canvas bg-surface-2 border-accent border-dashed border-[1.5px] m-0 min-h-[430px] p-5 relative rounded-lg">
              <div className="canvas-tag bg-accent text-white text-[9px] left-4 tracking-[.5px] absolute px-2 py-[1px] rounded top-[-9px]">
                插件画布 · {exts.find((e) => e.id === sel)?.name ?? '未知扩展'} ·
                播放器不绘制任何内容
              </div>
              <div className="plugin-grid grid gap-3.5 grid-cols-[1.2fr_1fr] grid-rows-[auto_auto] h-full">
                <div className={PCARD}>
                  <span className="pcard-tag">插件 · 频谱</span>
                  <h4>实时频谱</h4>
                  <div className="spectrum [&_i]:bg-accent [&_i]:flex-1 [&_i]:opacity-85 [&_i]:rounded-[2px_2px_0_0] items-end flex gap-[3px] h-[130px]">
                    <i style={{ height: '35%' }}></i>
                    <i style={{ height: '58%' }}></i>
                    <i style={{ height: '80%' }}></i>
                    <i style={{ height: '46%' }}></i>
                    <i style={{ height: '92%' }}></i>
                    <i style={{ height: '66%' }}></i>
                    <i style={{ height: '40%' }}></i>
                    <i style={{ height: '74%' }}></i>
                    <i style={{ height: '54%' }}></i>
                    <i style={{ height: '88%' }}></i>
                    <i style={{ height: '62%' }}></i>
                    <i style={{ height: '44%' }}></i>
                    <i style={{ height: '70%' }}></i>
                    <i style={{ height: '36%' }}></i>
                    <i style={{ height: '56%' }}></i>
                    <i style={{ height: '82%' }}></i>
                    <i style={{ height: '48%' }}></i>
                    <i style={{ height: '64%' }}></i>
                    <i style={{ height: '38%' }}></i>
                    <i style={{ height: '72%' }}></i>
                  </div>
                </div>
                <div className={PCARD}>
                  <span className="pcard-tag">插件 · 逐字歌词</span>
                  <h4>逐字歌词</h4>
                  <div className="lyric-lines [&_.l.cur]:text-accent [&_.l.cur]:text-[15px] [&_.l.cur]:font-semibold [&_.l.cur_em]:text-accent-strong [&_.l.cur_em]:not-italic [&_.l]:text-ink-3 [&_.l]:text-[12px] [&_.l]:text-center flex flex-col gap-2 h-[130px] justify-center">
                    <div className="l">夜色漫过了街角</div>
                    <div className="l cur">
                      照亮<em>孤独</em>的星光
                    </div>
                    <div className="l">我们在银河里远航</div>
                  </div>
                </div>
                <div className={PCARD}>
                  <span className="pcard-tag">插件 · 播放控制</span>
                  <h4>播放控制（本身就是插件）</h4>
                  <div className="pctrl [&_.play-main]:h-9 [&_.play-main]:w-9 items-center flex gap-3.5 justify-center px-0 py-2.5">
                    <button className="icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-[150ms] h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5">
                      <Icon name="i-prev" />
                    </button>
                    <Tooltip content={playing ? '暂停' : '播放'}>
                      <button
                        className="play-main [&_.icon]:fill-white [&_.icon]:h-4 [&_.icon]:stroke-none [&_.icon]:w-4 bg-accent text-white grid flex-none h-7.5 hover:bg-accent-strong place-items-center rounded-full w-7.5"
                        onClick={() => setPlaying((v) => !v)}
                      >
                        <Icon name={playing ? 'i-pause' : 'i-play'} />
                      </button>
                    </Tooltip>
                    <button className="icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-[150ms] h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5">
                      <Icon name="i-next" />
                    </button>
                  </div>
                </div>
                <div className={PCARD}>
                  <span className="pcard-tag">插件 · 队列 / 场景</span>
                  <h4>队列与音效场景</h4>
                  <div className="mini-queue [&_.qrow]:px-1.5 [&_.qrow]:py-1 flex flex-col gap-1.5">
                    {QUEUE_ROWS.map((row) => (
                      <div
                        key={row.num}
                        className="qrow [&_.num]:text-ink-3 [&_.num]:text-[10px] [&_.num]:w-3.5 [&_.qd]:text-ink-3 [&_.qd]:text-[10px] [&_.qt]:text-ink [&_.qt]:flex-1 [&_.qt]:text-[11px] items-center text-ink-2 flex gap-2.5 hover:bg-surface-2 px-2 py-1.5 rounded-md"
                      >
                        <span className="num">{row.num}</span>
                        <span className="qt">{row.qt}</span>
                        <span className="qd">{row.dur}</span>
                      </div>
                    ))}
                  </div>
                  <div className="scenes flex flex-wrap gap-2" style={{ marginTop: 12 }}>
                    {SCENES.map((name, i) => (
                      <span
                        key={name}
                        className={`scene${i === 0 ? ' on' : ''} [&.on]:bg-accent-soft [&.on]:border-accent [&.on]:text-accent bg-surface-2 border-line border-solid border text-ink-2 text-[10px] px-3 py-[7px] rounded-2xl`}
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
