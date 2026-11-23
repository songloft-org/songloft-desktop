import { useToasts } from '@/state/useToasts'

/**
 * 轻量提示条：原型是一颗**居中的胶囊**（`.toast`），同时只显示一条 —— 新的顶掉旧的。
 *
 * ★ 不做堆栈：旧实现那样一条条往上叠，在 300px 的迷你窗里会把内容顶出屏幕；
 *   而操作回执本来就只需要「刚发生的那一下」。
 */
export function Toasts() {
  const toasts = useToasts((state) => state.toasts)
  const latest = toasts[toasts.length - 1]
  if (!latest) return null

  return (
    <div
      className="toast pointer-events-none fixed bottom-[26px] left-1/2 z-[300] -translate-x-1/2 rounded-full bg-[rgba(44,43,51,.93)] px-3.5 py-[7px] text-[10.5px] tracking-[.2px] text-white shadow-[var(--shadow)]"
      role="status"
    >
      {latest.message}
      {latest.detail ? <span className="ml-1.5 opacity-70">· {latest.detail}</span> : null}
    </div>
  )
}
