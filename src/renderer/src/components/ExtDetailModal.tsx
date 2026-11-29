import { useEffect, type ReactNode } from 'react'
import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import { createPortal } from 'react-dom'
import { permDesc, sensitivePerms, type InstalledExt } from '@/lib/extensions'
import { useWinHost } from './ui/win-host'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/** 扩展详情弹窗：扩展管理与扩展商店共用——完整权限清单是主角（敏感项警示色），
 *  顺带收容行内放不下的 meta（许可证 / 最低宿主版本 / 入口 / 更新时间），
 *  描述全文也不再截断。弹窗范式与添加电台（rc-mask / rc-dialog）同一家。
 *  蒙版 portal 到最近 `.win`（= Electron 程序的窗体卡片）：盖住窗体
 *  而非浏览器视口——设计画布上有多个 .win 屏，fixed 会盖到画布其他区域。
 *  actions 是可选的底部操作区：管理页传启停 / 常驻 / 更新 / 卸载，商店详情不传。 */
export function ExtDetailModal({
  ext,
  onClose,
  actions
}: {
  ext: InstalledExt
  onClose: () => void
  actions?: ReactNode
}) {
  // 蒙版 portal 到 .win：切面时自行关闭，避免盖在新界面上
  useCloseOnSurfaceChange(onClose)
  const { ref, host } = useWinHost<HTMLDivElement>()
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  const meta: [string, string | null][] = [
    ['来源', ext.source ?? null],
    ['作者', ext.author || null],
    ['许可证', ext.license ?? null],
    ['最低宿主版本', ext.minHostVersion ? `≥ ${ext.minHostVersion}` : null],
    ['入口', ext.entryPath],
    ['渲染引擎', ext.renderEngine || null],
    ['最近更新', ext.updatedAt?.slice(0, 10) ?? null]
  ]

  const dialog = (
    <div
      ref={ref}
      className="rc-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 absolute z-40"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose()
      }}
    >
      <div
        className="exd-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-h-full max-w-full overflow-y-auto pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-[0_20px_48px_rgba(20,18,40,.26)] w-[358px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="exd-title"
      >
        <div className="items-center flex gap-2 mb-[1px]">
          <span className={`ext-av ${ext.tone}`}>{ext.name.slice(0, 1)}</span>
          <b
            id="exd-title"
            className="min-w-0 truncate text-[13px] font-bold text-ink tracking-[.2px]"
          >
            {ext.name}
          </b>
          <span className="flex-1"></span>
          <Tooltip content="关闭">
            <button
              className="grid h-5.5 w-5.5 place-items-center rounded-[5px] text-ink-3 duration-[120ms] transition-all hover:bg-surface-2 hover:text-ink [&_.icon]:h-[13px] [&_.icon]:w-[13px]"
              onClick={onClose}
            >
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>

        {/* 徽标行与列表行同一套：版本 / 引擎 / 状态 / 常驻 */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="ext-badge">v{ext.version}</span>
          {ext.renderEngine ? <span className="ext-badge">{ext.renderEngine}</span> : null}
          {ext.update ? <span className="ext-badge accent">可更新 v{ext.update}</span> : null}
          {ext.status === 'error' ? <span className="ext-badge warn">运行异常</span> : null}
          {ext.status === 'disabled' ? <span className="ext-badge">已禁用</span> : null}
          {ext.pinned ? <span className="ext-badge accent">常驻</span> : null}
        </div>

        {ext.desc ? (
          <div className="text-[10.5px] leading-[1.55] text-ink-2 [overflow-wrap:anywhere]">
            {ext.desc}
          </div>
        ) : null}

        {/* meta 行：有值才渲染（真实数据里 license/作者/主页都可能缺） */}
        <div className="flex flex-col gap-[5px] border-line border-solid border-t pt-2.5">
          {ext.homepage ? (
            <div className="flex items-baseline gap-2 text-[10.5px]">
              <span className="w-[72px] flex-none font-semibold text-ink-3">主页</span>
              <a
                className="text-accent [overflow-wrap:anywhere] hover:underline"
                href={ext.homepage}
                target="_blank"
                rel="noreferrer"
              >
                {ext.homepage}
              </a>
            </div>
          ) : null}
          {meta
            .filter(([, v]) => v !== null)
            .map(([k, v]) => (
              <div key={k} className="flex items-baseline gap-2 text-[10.5px]">
                <span className="w-[72px] flex-none font-semibold text-ink-3">{k}</span>
                <span className="min-w-0 text-ink-2 [overflow-wrap:anywhere]">{v}</span>
              </div>
            ))}
        </div>

        {/* 权限清单：敏感项警示色，chip 悬停看说明；未收录的权限名原样展示 */}
        {ext.permissions?.length ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[10.5px] font-semibold text-ink-3">
              权限 · {ext.permissions.length} 项
            </span>
            <div className="flex flex-wrap gap-1">
              {ext.permissions.map((p) => (
                <Tooltip key={p} content={permDesc[p] ?? p}>
                  <span
                    className={`rounded-[6px] border border-solid px-1.5 py-[2px] font-mono text-[10px] ${
                      sensitivePerms.has(p)
                        ? 'border-[#D9706B]/40 bg-[rgba(217,112,107,.08)] text-[#C8625C]'
                        : 'border-line bg-surface-2 text-ink-2'
                    }`}
                  >
                    {p}
                  </span>
                </Tooltip>
              ))}
            </div>
            <span className="text-[9.5px] leading-[1.45] text-ink-3">
              橙色为敏感权限：可触达扩展沙箱之外（网络 / 文件 / 命令执行）
            </span>
          </div>
        ) : null}

        {/* 操作区由调用方给：与行尾 ⋯ 菜单同一组动作，按钮样式沿用 ext-btn */}
        {actions ? (
          <div className="border-line flex flex-wrap gap-1.5 border-t pt-2.5">{actions}</div>
        ) : null}
      </div>
    </div>
  )

  // host 尚未解析时（首帧）就地渲染——useLayoutEffect 已在绘制前补上 portal
  return host ? createPortal(dialog, host) : dialog
}
