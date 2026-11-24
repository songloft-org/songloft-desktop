import { createPortal } from 'react-dom'

import type { Toast, ToastTone } from '@/state/useToasts'
import { useToasts } from '@/state/useToasts'
import { Icon } from './Icon'

/** 四类提示的视觉口径：状态圆底 + 专属图标；文字色 / 底色都用同一份色值 */
const TONE_STYLE: Record<ToastTone, { icon: string; color: string; bg: string }> = {
  success: { icon: 'i-check', color: '#35c88c', bg: 'rgba(53,200,140,.14)' },
  error: { icon: 'i-alert', color: 'var(--color-danger)', bg: 'rgba(200,98,92,.14)' },
  warning: { icon: 'i-alert', color: '#d69e2e', bg: 'rgba(214,158,46,.16)' },
  info: { icon: 'i-info', color: 'var(--color-accent)', bg: 'var(--color-accent-soft)' }
}

const CLOSE_BTN =
  'bg-transparent border-0 cursor-pointer flex-none flex h-6 w-6 hover:bg-surface-2 hover:text-ink items-center justify-center p-1 text-ink-3 rounded-md transition-colors [&_.icon]:h-3 [&_.icon]:w-3'

/**
 * Toast 宿主：整个应用唯一的提示出口。
 *
 * · 位置钉死在右上角（右缘对齐顶栏 14px，top 从顶栏下缘 8px 起 —— 「关闭按钮下方
 *   区域」，不与窗控重叠）；portal 到 body + fixed：不受 .surface 显隐 / overflow 裁切；
 * · 多条按出现顺序纵向排列（flex-col + gap），互不重叠遮挡；
 * · 自动关闭（store 的 3 秒 TTL）与手动关闭（×）走同一条 dismiss：两段式移除，
 *   出场动画占位结束后才真正摘掉，列不跳位（见 useToasts / base.css 的 toast 动画）。
 * · 迷你形态不挂载（App 里条件渲染）：迷你条整窗只有 320px 宽，toast 会盖满它。
 */
export function ToastHost() {
  const toasts = useToasts((s) => s.toasts)
  const dismiss = useToasts((s) => s.dismiss)
  if (!toasts.length) return null
  return createPortal(
    <div
      aria-label="提示消息"
      className="pointer-events-none fixed right-3.5 top-13 z-[300] flex flex-col gap-2"
      role="region"
    >
      {toasts.map((t: Toast) => {
        const style = TONE_STYLE[t.tone]
        return (
          <div
            key={t.id}
            className="toast-item pointer-events-auto flex w-[320px] items-start gap-2.5 border-line border border-solid bg-surface rounded-lg py-2.5 pl-3 pr-1.5 shadow-[0_6px_20px_rgba(20,16,38,.18)]"
            data-leaving={t.leaving ? 'true' : undefined}
            role="status"
          >
            <span
              className="flex h-7 w-7 flex-none items-center justify-center rounded-full"
              style={{ background: style.bg, color: style.color }}
            >
              <Icon name={style.icon} className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1 py-px">
              <div className="text-[12.5px] leading-[1.5] text-ink">{t.message}</div>
              {t.detail ? (
                <div className="mt-0.5 break-words text-[11px] leading-[1.5] text-ink-3">
                  {t.detail}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="关闭提示"
              className={CLOSE_BTN}
              onClick={() => dismiss(t.id)}
            >
              <Icon name="i-close" />
            </button>
          </div>
        )
      })}
    </div>,
    document.body
  )
}
