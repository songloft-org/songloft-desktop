import { useEffect } from 'react'

import { useConfirm } from '@/state/useConfirm'

/**
 * 自绘确认框的宿主：唯一一处画它的地方（见 state/useConfirm）。
 *
 * Esc 与点遮罩都按「取消」收场 —— 破坏性动作不该靠点偏一点就误确认。
 */
export function ConfirmDialogHost() {
  const options = useConfirm((state) => state.options)
  const answer = useConfirm((state) => state.answer)

  useEffect(() => {
    if (!options) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') answer(false)
      if (event.key === 'Enter') answer(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [options, answer])

  if (!options) return null

  return (
    <div className="fixed inset-0 z-[320] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-[var(--mask)]"
        onClick={() => answer(false)}
        aria-hidden="true"
      />
      <div
        className="relative w-[340px] max-w-full rounded-[11px] border border-solid border-line bg-surface p-4 shadow-[0_20px_48px_rgba(20,18,40,.26)]"
        role="dialog"
        aria-modal="true"
        aria-label={options.title}
      >
        <div className="mb-1.5 flex items-center justify-between">
          <b className="text-[12.5px] font-bold tracking-[.2px] text-ink">{options.title}</b>
          <button
            className="grid h-[22px] w-[22px] place-items-center rounded-[5px] text-ink-3 hover:bg-surface-2 hover:text-ink"
            onClick={() => answer(false)}
            aria-label="关闭"
          >
            ×
          </button>
        </div>
        <p className="mb-3 text-[10px] leading-[1.7] text-ink-2">{options.message}</p>
        <div className="flex items-center justify-end gap-1.5">
          <button className="btn-soft" onClick={() => answer(false)}>
            {options.cancelLabel ?? '取消'}
          </button>
          <button
            className={options.danger ? 'btn-danger solid' : 'btn-solid'}
            onClick={() => answer(true)}
          >
            {options.confirmLabel ?? '确定'}
          </button>
        </div>
      </div>
    </div>
  )
}
