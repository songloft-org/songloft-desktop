import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './ui/Icon'
import { installedExts, permDesc, type InstalledExt } from '@/lib/extensions'
import { ExtDetailModal } from './ExtDetailModal'
import { ConfirmDialog } from './ConfirmDialog'
import { Tooltip } from './ui/Tooltip'

/**
 * 扩展管理页：只列已经装上的，「还能装的」在扩展商店里（页头右上角唯一入口）。
 * 布局按当前 UI 的紧凑口径重排（不是照抄参考稿的三行卡）：
 * 一行 = 图标 + 名称/徽标 + 描述次行 + 「来源 · 作者 · 主页」第三行 + 右端启用开关与 ⋯ 菜单，
 * 三行文本把元信息和描述分开：描述过长省略号截断，不会把主页链接挤没。
 * 行内「权限 N」徽标：悬停 tooltip 速览清单，点开详情弹窗（完整权限 + meta）。
 * ⋯ 菜单两个入口：点按钮（锚定行内）或行上右键（fixed 在鼠标坐标，防出屏）。
 * 已装列表（exts）受控于外层：标题栏扩展 tab 与这里共用一份数据，「显示在导航栏」开关
 * 改的就是它——本组件只做展示与交互，不持有数据。
 */
export function ExtensionsManage({
  exts,
  onExts,
  onOpenStore
}: {
  exts: InstalledExt[]
  onExts: (update: (prev: InstalledExt[]) => InstalledExt[]) => void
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

  /** 拖拽落位：写回全量序列（停用的也带着，否则重新启用时它会莫名跳到末尾） */
  const dropAt = (to: number) => {
    const from = dragIdx
    setDragIdx(null)
    setOverIdx(null)
    if (from === null || from === to) return
    onExts((prev) => {
      const next = [...prev]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  /** 启用开关：运行异常的行关掉即归为停用（mock 不模拟重试恢复） */
  const toggle = (id: string) =>
    onExts((prev) =>
      prev.map((e) =>
        e.id === id ? { ...e, status: e.status === 'active' ? 'disabled' : 'active' } : e
      )
    )
  const togglePin = (id: string) =>
    onExts((prev) => prev.map((e) => (e.id === id ? { ...e, pinned: !e.pinned } : e)))
  /** 显示在扩展模式标题栏（tab 形态）：缺省显示，勾掉即收进 ⋯ 折叠菜单 */
  const toggleNav = (id: string) =>
    onExts((prev) =>
      prev.map((e) => (e.id === id ? { ...e, showInNav: e.showInNav === false } : e))
    )
  /** 卸载是不可逆动作：菜单只负责打开确认弹窗，真删在弹窗的确认回调里 */
  const uninstall = (e: InstalledExt) => setConfirmUninstall(e)

  /** 行内更新钮，双态：没查过 = 检查更新（mock 出一个 minor 新版）；查到了 = 就地升级 */
  const checkUpdate = (id: string) =>
    onExts((prev) =>
      prev.map((e) => {
        if (e.id !== id) return e
        if (e.update) return { ...e, version: e.update, update: undefined }
        const [major, minor] = e.version.split('.').map(Number)
        return { ...e, update: `${major}.${minor + 1}.0` }
      })
    )
  /** 全部更新：所有带新版的行就地升级；升完 pendingUpdates 归零，按钮自己灰回去 */
  const updateAll = () =>
    onExts((prev) =>
      prev.map((e) => (e.update ? { ...e, version: e.update, update: undefined } : e))
    )
  /** 刷新 = 重新读取已安装列表：回到初始快照（拖拽/开关/卸载/检查结果一并还原） */
  const reload = () => {
    setOpenMenu(null)
    onExts(() => installedExts.map((e) => ({ ...e })))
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
          <div className="text-ink text-[16px] font-bold tracking-[.2px]">扩展管理</div>
          <div className="text-ink-3 mt-0.5 text-[11px]">
            {exts.length > 0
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
          <button className="ext-btn" disabled={pendingUpdates === 0} onClick={updateAll}>
            <Icon name="i-refresh" />
            全部更新
          </button>
        </Tooltip>
        <span className="flex-1"></span>
        <Tooltip content="重新读取已安装列表">
          <button className="ext-btn" onClick={reload}>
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
            ev.target.value = ''
          }}
        />
      </div>

      {exts.length === 0 ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-puzzle" className="text-ink-3 h-6 w-6" />
          <div className="text-[11.5px]">还没有安装扩展</div>
          <div className="text-[10.5px]">右上角「扩展商店」里能直接装，也可以上传本地插件包</div>
        </div>
      ) : (
        <div className="ext-list flex-1">
          {exts.map((e, i) => {
            const enabled = e.status === 'active'
            return (
              <div
                key={e.id}
                className={`ext-row${dragIdx === i ? ' dragging' : ''}${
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
                <span className={`ext-av ${e.tone}`}>{e.name.slice(0, 1)}</span>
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
                    {e.pinned ? <span className="ext-badge accent">常驻</span> : null}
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
                {/* 行内只留最高频的启用开关；偏好与低频动作收进行尾 ⋯ 菜单，
                    危险的卸载殿后（与工具栏「分组 + 殿后」同一逻辑） */}
                <button
                  className={`switch${enabled ? ' on' : ''}`}
                  aria-label={`启用 ${e.name}`}
                  aria-pressed={enabled}
                  onClick={() => toggle(e.id)}
                ></button>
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
                    <button onClick={() => toggleNav(e.id)}>
                      <Icon name="i-puzzle" />
                      显示在导航栏
                      {e.showInNav !== false ? <Icon name="i-check" className="chk" /> : null}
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

      {detail ? <ExtDetailModal ext={detail} onClose={() => setDetailId(null)} /> : null}
      {confirmUninstall ? (
        <ConfirmDialog
          title={`卸载「${confirmUninstall.name}」`}
          content="它保存的数据将一并删除。卸载后无法恢复！"
          confirmLabel="卸载"
          danger
          onConfirm={() => {
            onExts((prev) => prev.filter((x) => x.id !== confirmUninstall.id))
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
            // mock 没有独立的残留数据层：真实实现应调后端清理接口后刷新列表
            setConfirmCleanup(false)
          }}
          onClose={() => setConfirmCleanup(false)}
        />
      ) : null}
    </div>
  )
}
