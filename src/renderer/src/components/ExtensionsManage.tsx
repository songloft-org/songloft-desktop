import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Switch } from '@headlessui/react'
import { Icon } from './ui/Icon'
import { ExtIcon } from './ui/ExtIcon'
import { permDesc, type InstalledExt } from '@/lib/extensions'
import { useExtensionRuntime, usePlugins } from '@/state/usePlugins'
import { ExtDetailModal } from './ExtDetailModal'
import { ConfirmDialog } from './ConfirmDialog'
import { Tooltip } from './ui/Tooltip'

/**
 * 行内运行时标记：「播放中 / 已静音」+ 静音开关。
 *
 * ★ 只订阅**本行那一个 entryPath**：playing 随扩展页起停高频变化，若把这两位塞进
 *   InstalledExt，每次起停都会重建整张列表（见 state/usePlugins 文件头那条取舍）。
 * ★ 只在「真的在出声」或「用户静音过」时出现 —— 平时行里不该多一颗常驻按钮。
 * ★ 管理页背后扩展继续出声是刻意的（切走不销毁页面，见 components/ExtendedMode），
 *   所以这里必须有可见的指示与处置入口，否则用户不知道声音是从哪来的。
 */
function RuntimeBadge({ entryPath }: { entryPath: string }) {
  const runtime = useExtensionRuntime(entryPath)
  if (!runtime.playing && !runtime.muted) return null
  return (
    <>
      {runtime.playing ? (
        <Tooltip content="这个扩展正在出声（切到别的页面也会继续）">
          <span className="ext-badge accent">播放中</span>
        </Tooltip>
      ) : (
        <span className="ext-badge">已静音</span>
      )}
      <Tooltip content={runtime.muted ? '取消静音这个扩展' : '静音这个扩展'}>
        <button
          className="ext-icobtn inline-grid h-4 w-4 place-items-center rounded-ctl"
          aria-label={`${runtime.muted ? '取消静音' : '静音'}：${entryPath}`}
          // 行本身可点开详情：这一下别冒泡过去
          onClick={(ev) => {
            ev.stopPropagation()
            usePlugins.getState().toggleMuted(entryPath)
          }}
        >
          <Icon name={runtime.muted ? 'i-volume-x' : 'i-volume'} className="h-[13px] w-[13px]" />
        </button>
      </Tooltip>
    </>
  )
}

/**
 * 扩展管理页：只列已经装上的，「还能装的」在扩展商店里（页头右上角唯一入口）。
 * 布局按当前 UI 的紧凑口径重排（不是照抄参考稿的三行卡）：
 * 一行 = 图标 + 名称/徽标 + 描述次行 + 「来源 · 作者 · 主页」第三行 + 右端「显示在导航栏」开关与 ⋯ 菜单，
 * 三行文本把元信息和描述分开：描述过长省略号截断，不会把主页链接挤没。
 * 行内「权限 N」徽标：悬停 tooltip 速览清单，点开详情弹窗（完整权限 + meta）。
 * ⋯ 菜单收偏好与低频动作：启用/禁用（文案即动作：启用的显示「禁用」，禁用的显示「启用」）、
 * 常驻运行、详情、检查更新、卸载殿后。菜单两种打开方式：点 ⋯ 按钮（锚定行内）或
 * 行上右键（fixed 在鼠标坐标，防出屏）。
 * 禁用态整行置灰 + 「已禁用」徽标，状态由 store 乐观更新驱动，翻转即同步样式。
 * 已装列表（exts）受控于外层：标题栏扩展 tab 与这里共用一份数据，「显示在导航栏」开关
 * 改的是服务端 tab-config 的 plugin_tabs（出现即显示，与 Flutter / Web 共享）——
 * 本组件只做展示与交互，不持有数据。
 */
export function ExtensionsManage({
  exts,
  loading,
  error,
  navFull,
  onToggle,
  onToggleNav,
  onTogglePin,
  onMove,
  onCheckUpdate,
  onUpdate,
  onUpdateAll,
  onUninstall,
  onUpload,
  onRefresh,
  onCleanup,
  onOpenStore
}: {
  exts: InstalledExt[]
  loading: boolean
  error: string | null
  /** 导航栏可选入口已满（曲库 + active 插件 ≤ 10，服务端同一口径）：未显示的开关置灰 */
  navFull: boolean
  onToggle: (id: string, enabled: boolean) => void
  onToggleNav: (id: string) => void
  onTogglePin: (id: string) => void
  onMove: (from: number, to: number) => void
  onCheckUpdate: (id: string) => void
  onUpdate: (id: string) => void
  onUpdateAll: () => void
  onUninstall: (id: string) => void
  onUpload: (file: File) => void
  onRefresh: () => void
  onCleanup: () => void
  onOpenStore: () => void
}) {
  // 拖拽排序：拖起下标 + 悬停落点下标（纯交互瞬时态，不进数据层）
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)
  // 「上传插件」由隐藏 file input 承担：点按钮 → 触发 input（文件必须由点击直接触发）
  const fileRef = useRef<HTMLInputElement>(null)
  // 行尾 ⋯ 菜单当前展开的扩展 id（同一时刻至多一个）。atMore = 点 ⋯ 打开
  // （锚定按钮行内定位）；否则为行上右键打开（fixed 在鼠标坐标）
  const [openMenu, setOpenMenu] = useState<{
    id: string
    atMore?: boolean
    x: number
    y: number
  } | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  // 详情弹窗当前展示的扩展 id（⋯ 菜单里的「权限 N 项」打开）
  const [detailId, setDetailId] = useState<string | null>(null)
  const detail = exts.find((e) => e.id === detailId) ?? null
  // 「清理卸载残留」确认弹窗：破坏性动作，先确认再动手
  const [confirmCleanup, setConfirmCleanup] = useState(false)
  // 「卸载」确认弹窗：携带待卸载的扩展（null = 关闭）；原 window.confirm 已迁移至此
  const [confirmUninstall, setConfirmUninstall] = useState<InstalledExt | null>(null)

  const enabledCount = exts.filter((e) => e.status === 'active').length
  const pendingUpdates = exts.filter((e) => e.update).length

  /** 拖拽落位：写回全量 entryPath 序列（停用的也带着，否则重新启用时它会跳到末尾） */
  const dropAt = (to: number) => {
    const from = dragIdx
    setDragIdx(null)
    setOverIdx(null)
    if (from === null || from === to) return
    onMove(from, to)
  }

  /**
   * 启用 / 禁用（⋯ 菜单动作项，文案即动作）：菜单里显示的是**将要执行**的动作 ——
   * 启用中的扩展显示「禁用」，点击发 enabled=false 真正停用；禁用的显示「启用」，
   * 点击发 enabled=true。真状态来自后端，界面只把意图交给调用方（store 里乐观翻）。
   */
  const toggle = (id: string) => {
    const e = exts.find((item) => item.id === id)
    if (e) onToggle(id, e.status !== 'active')
  }
  const togglePin = (id: string) => onTogglePin(id)
  /** 显示在扩展模式标题栏（行内开关，tab 形态）：缺省显示，关掉即收进「更多扩展」折叠菜单 */
  const toggleNav = (id: string) => onToggleNav(id)
  /** 卸载是不可逆动作：菜单只负责打开确认弹窗，真删在弹窗的确认回调里 */
  const uninstall = (e: InstalledExt) => setConfirmUninstall(e)

  /** 行内更新钮双态：没查过 = 调后端检查；查到了 = 就地升级 */
  const checkUpdate = (id: string) => {
    const e = exts.find((item) => item.id === id)
    if (e?.update) onUpdate(id)
    else onCheckUpdate(id)
  }

  // ⋯ 菜单开着时：点菜单/按钮以外或按 Esc 收起
  useEffect(() => {
    if (!openMenu) return
    const close = (ev: MouseEvent) => {
      const t = ev.target as HTMLElement
      if (!t.closest('.ext-menu') && !t.closest('.ext-more')) setOpenMenu(null)
    }
    const esc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpenMenu(null)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [openMenu])

  // 右键菜单（fixed 在鼠标坐标）防出屏：渲染后实测自身尺寸，越界一次 clamp
  useLayoutEffect(() => {
    if (!openMenu || openMenu.atMore) return
    const el = menuRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const nx = Math.max(8, Math.min(openMenu.x, window.innerWidth - r.width - 8))
    const ny = Math.max(8, Math.min(openMenu.y, window.innerHeight - r.height - 8))
    if (nx !== openMenu.x || ny !== openMenu.y) setOpenMenu({ ...openMenu, x: nx, y: ny })
  }, [openMenu])

  return (
    <div className="flex flex-1 flex-col gap-3 mt-3 pb-2.5">
      {/* 页头：标题 + 统计副标题；右上角「扩展商店」是商店的唯一入口，与商店页头
          左上角的「扩展管理」互为原路返回（一进一出都在同一个角上） */}
      <div className="flex flex-none items-start justify-between gap-3">
        <div>
          <div className="text-ink text-head font-bold tracking-[.2px]">扩展管理</div>
          <div className="text-ink-3 mt-0.5 text-ui">
            {loading
              ? '正在读取已安装扩展…'
              : exts.length > 0
                ? `${exts.length} 个已安装 · ${enabledCount} 个启用中 · 拖动可调整顺序`
                : '还没有安装扩展'}
          </div>
        </div>
        <button className="ext-btn primary" onClick={onOpenStore}>
          <Icon name="i-store" />
          扩展商店
        </button>
      </div>

      {/* 工具栏按语义分两组：左 = 「喂进来的」（上传添加 + 全部更新待办），
          右 = 「收尾用的」（刷新 + 清理卸载残留）——清理是破坏性动作，
          弹性空隙把它推离左侧高频操作区，且放最末殿后；刷新是低频查错，居右符合列表页惯例 */}
      <div className="flex flex-none items-center gap-1.5">
        <button className="ext-btn" onClick={() => fileRef.current?.click()}>
          <Icon name="i-upload" />
          上传插件
        </button>
        {/* 没有待更新就灰着：按钮亮不亮本身就是「有没有更新」的状态指示 */}
        <Tooltip content={pendingUpdates ? `${pendingUpdates} 个扩展有可用更新` : '没有可用的更新'}>
          <button className="ext-btn" disabled={pendingUpdates === 0} onClick={onUpdateAll}>
            <Icon name="i-refresh" />
            全部更新
          </button>
        </Tooltip>
        <span className="flex-1"></span>
        <Tooltip content="重新读取已安装列表">
          <button className="ext-btn" disabled={loading} onClick={onRefresh}>
            <Icon name="i-refresh" />
            刷新
          </button>
        </Tooltip>
        <Tooltip content="移除已卸载扩展遗留的数据">
          <button className="ext-btn" onClick={() => setConfirmCleanup(true)}>
            <Icon name="i-trash" />
            清理卸载残留
          </button>
        </Tooltip>
        {/* 选文件必须由点击直接触发：input 常挂、只看不见；清空 value 让同一文件可重选 */}
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".zip"
          onChange={(ev) => {
            const file = ev.target.files?.[0]
            ev.target.value = '' // 同一文件可重选
            if (file) onUpload(file)
          }}
        />
      </div>

      {error ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-alert" className="text-danger h-6 w-6" />
          <div className="text-ui">扩展列表加载失败</div>
          <div className="text-label">{error}</div>
          <button className="ext-btn mt-1" onClick={onRefresh}>
            重试
          </button>
        </div>
      ) : exts.length === 0 && !loading ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-puzzle" className="text-ink-3 h-6 w-6" />
          <div className="text-ui">还没有安装扩展</div>
          <div className="text-label">右上角「扩展商店」里能直接装，也可以上传本地插件包</div>
        </div>
      ) : (
        <div className="ext-list flex-1">
          {exts.map((e, i) => {
            const enabled = e.status === 'active'
            return (
              <div
                key={e.id}
                className={`ext-row${enabled ? '' : ' disabled'}${dragIdx === i ? ' dragging' : ''}${
                  overIdx === i && dragIdx !== null && dragIdx !== i ? ' over' : ''
                }`}
                draggable
                // 点行开详情；拖拽不会误触发——dragstart 一旦发生浏览器就不再派发 click，
                // 「点了没拖」才会走到这里。行内控件（开关/⋯/菜单/链接）自己消费点击，
                // closest 排除后不冒泡成「打开详情」
                onClick={(ev) => {
                  if ((ev.target as HTMLElement).closest('button, a, .ext-menu')) return
                  setDetailId(e.id)
                }}
                onDragStart={() => setDragIdx(i)}
                onDragOver={(ev) => {
                  // 不 preventDefault 浏览器会拒绝落点，onDrop 不触发
                  ev.preventDefault()
                  setOverIdx(i)
                }}
                onDrop={(ev) => {
                  ev.preventDefault()
                  dropAt(i)
                }}
                onDragEnd={() => {
                  setDragIdx(null)
                  setOverIdx(null)
                }}
                // 右键=更多菜单（fixed 在鼠标处）；菜单内部右键交还浏览器默认菜单
                onContextMenu={(ev) => {
                  ev.preventDefault()
                  if ((ev.target as HTMLElement).closest('.ext-menu')) return
                  setOpenMenu({ id: e.id, x: ev.clientX, y: ev.clientY })
                }}
              >
                {/* 抓手行首常隐、hover 显形：整行可拖，抓手只是提示 */}
                <Icon name="i-grip" className="ext-grip" />
                <ExtIcon icon={e.icon} source="installed" name={e.name} tone={e.tone} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Tooltip content={`${e.name} · ${e.entryPath}`}>
                      <span className="ext-name">{e.name}</span>
                    </Tooltip>
                    <span className="ext-badge">v{e.version}</span>
                    {/* 渲染引擎：后端声明了才展示（lynx / webview） */}
                    {e.renderEngine ? (
                      <Tooltip content={`渲染引擎 ${e.renderEngine}`}>
                        <span className="ext-badge">{e.renderEngine}</span>
                      </Tooltip>
                    ) : null}
                    {/* 权限数量：悬停 tooltip 列出全部（附中文说明），点开详情弹窗看完整信息 */}
                    {e.permissions?.length ? (
                      <Tooltip
                        content={e.permissions
                          .map((p) => (permDesc[p] ? `${p}（${permDesc[p]}）` : p))
                          .join('\n')}
                      >
                        <span className="ext-badge perm" onClick={() => setDetailId(e.id)}>
                          权限 {e.permissions.length}
                        </span>
                      </Tooltip>
                    ) : null}
                    {e.update ? (
                      <Tooltip content="检查到新版本，可就地升级">
                        <span className="ext-badge accent">可更新 v{e.update}</span>
                      </Tooltip>
                    ) : null}
                    {e.status === 'error' ? (
                      <Tooltip content="入口暂不可用，正在自动重试">
                        <span className="ext-badge warn">运行异常</span>
                      </Tooltip>
                    ) : null}
                    {e.status === 'disabled' ? (
                      <Tooltip content="已禁用：扩展不参与运行，可在「更多」菜单重新启用">
                        <span className="ext-badge">已禁用</span>
                      </Tooltip>
                    ) : null}
                    {e.pinned ? <span className="ext-badge accent">常驻</span> : null}
                    <RuntimeBadge entryPath={e.entryPath} />
                  </div>
                  <div className="ext-meta">
                    {/* 描述单独成行：太长就省略号截断，不再挤压后面的链接信息 */}
                    {e.desc}
                  </div>
                  <div className="ext-meta">
                    {/* 元信息固定第三行：来源 / 作者 / 主页，不随描述长短浮沉。
                        作者与来源都可能为空（知音无作者、本地包无来源），空段直接不渲染 */}
                    {(() => {
                      const meta = [e.source, e.author].filter(Boolean).join(' · ')
                      return (
                        <>
                          {meta ? <span className="dim">{meta}</span> : null}
                          {e.homepage ? (
                            <>
                              {meta ? <span className="dim"> · </span> : null}
                              <Tooltip content={e.homepage}>
                                <a className="link" href={e.homepage} target="_blank">
                                  主页 ↗
                                </a>
                              </Tooltip>
                            </>
                          ) : null}
                        </>
                      )
                    })()}
                  </div>
                </div>
                {/* 「显示在导航栏」用开关表达开/关（高频偏好，原在 ⋯ 菜单里）：
                    开 = 以 tab 形态显示在扩展模式标题栏；关 = 收进「更多扩展」折叠菜单。
                    状态来自服务端 tab-config 的 plugin_tabs（出现即显示）。
                    停用项始终不进任何入口位，开关一并置灰，避免设了却看不到效果；
                    可选入口已满（曲库 + active 插件 ≤ 10）且当前未显示的也置灰 ——
                    点了只会吃服务端 400 */}
                <Tooltip
                  content={
                    navFull && e.showInNav !== true
                      ? '导航栏入口已满（最多 10 个）'
                      : '显示在导航栏'
                  }
                >
                  <Switch
                    checked={e.showInNav !== false}
                    disabled={!enabled || (navFull && e.showInNav !== true)}
                    aria-label={`显示在导航栏：${e.name}`}
                    onChange={() => toggleNav(e.id)}
                    className={`switch${e.showInNav !== false ? ' on' : ''}`}
                  />
                </Tooltip>
                {/* ⋯ 菜单收偏好与低频动作：启停也收进来（文案即动作），危险的卸载殿后 */}
                <Tooltip content="更多操作">
                  <button
                    className={`ext-icobtn ext-more${openMenu?.id === e.id && openMenu.atMore ? ' on' : ''}`}
                    aria-expanded={openMenu?.id === e.id && openMenu.atMore}
                    onClick={() =>
                      setOpenMenu(
                        openMenu?.id === e.id && openMenu.atMore
                          ? null
                          : { id: e.id, atMore: true, x: 0, y: 0 }
                      )
                    }
                  >
                    <Icon name="i-more" />
                  </button>
                </Tooltip>
                {openMenu?.id === e.id ? (
                  <div
                    ref={openMenu.atMore ? undefined : menuRef}
                    className="ext-menu"
                    style={
                      openMenu.atMore
                        ? undefined
                        : // right: 'auto' 必须——类里的 right: 4px 与 fixed left 同设会把
                          // 菜单宽度拉伸到近满屏，clamp 测量随之永不收敛（死循环）
                          { position: 'fixed', left: openMenu.x, top: openMenu.y, right: 'auto' }
                    }
                  >
                    {/* 启停：文案即动作 —— 启用中的显示「禁用」，点击发 enabled=false
                        真正停用；禁用中的显示「启用」。store 乐观翻转，失败回滚并弹错 */}
                    <button
                      onClick={() => {
                        setOpenMenu(null)
                        toggle(e.id)
                      }}
                    >
                      <Icon name="i-switch" />
                      {enabled ? '禁用' : '启用'}
                    </button>
                    <button onClick={() => togglePin(e.id)}>
                      <Icon name="i-pin" />
                      常驻运行
                      {e.pinned ? <Icon name="i-check" className="chk" /> : null}
                    </button>
                    <div className="sep"></div>
                    {/* 详情：完整权限清单 + 行内放不下的 meta（描述全文也不截断） */}
                    <button
                      onClick={() => {
                        setOpenMenu(null)
                        setDetailId(e.id)
                      }}
                    >
                      <Icon name="i-info" />
                      详情
                    </button>
                    <button
                      onClick={() => {
                        setOpenMenu(null)
                        checkUpdate(e.id)
                      }}
                    >
                      <Icon name={e.update ? 'i-download' : 'i-refresh'} />
                      {e.update ? `更新至 v${e.update}` : '检查更新'}
                    </button>
                    <button
                      className="danger"
                      onClick={() => {
                        setOpenMenu(null)
                        uninstall(e)
                      }}
                    >
                      <Icon name="i-trash" />
                      卸载
                    </button>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      )}

      {detail ? (
        <ExtDetailModal
          ext={detail}
          onClose={() => setDetailId(null)}
          actions={
            <>
              <button className="ext-btn" onClick={() => toggle(detail.id)}>
                <Icon name="i-switch" />
                {detail.status === 'active' ? '禁用' : '启用'}
              </button>
              <button className="ext-btn" onClick={() => togglePin(detail.id)}>
                <Icon name="i-pin" />
                常驻运行
                {detail.pinned ? <Icon name="i-check" /> : null}
              </button>
              <button className="ext-btn" onClick={() => checkUpdate(detail.id)}>
                <Icon name={detail.update ? 'i-download' : 'i-refresh'} />
                {detail.update ? `更新至 v${detail.update}` : '检查更新'}
              </button>
              {/* 卸载先收起详情，确认弹窗再问一次；真删仍在确认回调里 */}
              <button
                className="ext-btn danger"
                onClick={() => {
                  setDetailId(null)
                  uninstall(detail)
                }}
              >
                <Icon name="i-trash" />
                卸载
              </button>
            </>
          }
        />
      ) : null}
      {confirmUninstall ? (
        <ConfirmDialog
          title={`卸载「${confirmUninstall.name}」`}
          content="它保存的数据将一并删除。卸载后无法恢复！"
          confirmLabel="卸载"
          danger
          onConfirm={() => {
            onUninstall(confirmUninstall.id)
            setConfirmUninstall(null)
          }}
          onClose={() => setConfirmUninstall(null)}
        />
      ) : null}
      {confirmCleanup ? (
        <ConfirmDialog
          title="清理卸载残留"
          content="请确认是否清理已卸载扩展残留的数据？清理后无法恢复！"
          confirmLabel="清理"
          danger
          onConfirm={() => {
            onCleanup()
            setConfirmCleanup(false)
          }}
          onClose={() => setConfirmCleanup(false)}
        />
      ) : null}
    </div>
  )
}
