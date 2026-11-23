import { useEffect } from 'react'
import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import { createPortal } from 'react-dom'
import { useWinHost } from './ui/win-host'
import { Icon } from './ui/Icon'

/**
 * 通用确认弹窗：破坏性 / 不可逆动作的统一确认范式（首个使用方是扩展管理的
 * 「清理卸载残留」）。结构与 ExtDetailModal / RegistrySourcesModal 同一家：
 * rc-mask 盖最近 .win（= Electron 窗体卡片）、ESC / 点蒙版关闭、底部右对齐
 * 取消 + 确认。danger 时确认钮用红描边（.ext-btn.danger）标示不可逆。
 * 由父级条件渲染控制开合（与其它弹窗同一习惯），onConfirm 后记得自行关闭。
 */
export function ConfirmDialog({
  title,
  content,
  confirmLabel = '确定',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onClose
}: {
  title: string
  /** 正文：纯文案或带强调结构的节点 */
  content: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  /** 破坏性动作：确认钮红描边 */
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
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

  const dialog = (
    <div
      ref={ref}
      className="rc-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 absolute z-40"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose()
      }}
    >
      <div
        className="bg-surface border-line border-solid border flex flex-col gap-3 max-h-full max-w-full overflow-y-auto pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-[0_20px_48px_rgba(20,18,40,.26)] w-[288px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cf-title"
      >
        <div className="items-center flex gap-2">
          <b id="cf-title" className="flex-1 text-[13px] font-bold text-ink tracking-[.2px]">
            {title}
          </b>
          <button
            className="grid h-5.5 w-5.5 place-items-center rounded-[5px] text-ink-3 duration-[120ms] transition-all hover:bg-surface-2 hover:text-ink [&_.icon]:h-[13px] [&_.icon]:w-[13px]"
            title="关闭"
            onClick={onClose}
          >
            <Icon name="i-close" />
          </button>
        </div>

        <div className="text-[10.5px] leading-[1.55] text-ink-2 [overflow-wrap:anywhere]">
          {content}
        </div>

        <div className="flex flex-none justify-end gap-1.5">
          <button className="ext-btn" onClick={onClose}>
            {cancelLabel}
          </button>
          <button className={`ext-btn${danger ? ' danger' : ''}`} autoFocus onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )

  // host 尚未解析时（首帧）就地渲染——useLayoutEffect 已在绘制前补上 portal
  return host ? createPortal(dialog, host) : dialog
}
