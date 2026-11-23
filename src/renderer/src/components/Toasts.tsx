import { useToasts } from '@/state/useToasts'

/**
 * 轻量提示条（替代原生 notification 与 Flutter 端的 SnackBar）。
 *
 * 居中落在窗口底部、播放条之上；错误档停留更久（6.5s vs 3.2s），因为它通常要读细节。
 * 位置用 fixed 挂在窗口上 —— 页面槽常驻之后，挂进某一页会让提示随页面一起被藏起来。
 */
export function Toasts() {
  const toasts = useToasts((state) => state.toasts)
  const dismiss = useToasts((state) => state.dismiss)

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[72px] z-[300] flex flex-col items-center gap-1.5">
      {toasts.map((item) => (
        <button
          key={item.id}
          onClick={() => dismiss(item.id)}
          className={`pointer-events-auto flex max-w-[520px] flex-col items-start gap-0.5 rounded-[10px] px-3.5 py-2 text-left text-[10.5px] leading-[1.5] text-white shadow-[0_8px_24px_rgba(20,16,38,.28)] duration-150 transition-all ${
            item.tone === 'error'
              ? 'bg-[rgba(200,98,92,.96)]'
              : item.tone === 'success'
                ? 'bg-[rgba(63,158,128,.96)]'
                : 'bg-[rgba(44,43,51,.93)]'
          }`}
          role="status"
        >
          <span>{item.message}</span>
          {item.detail ? <span className="text-[9.5px] opacity-80">{item.detail}</span> : null}
        </button>
      ))}
    </div>
  )
}
