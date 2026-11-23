import { useClientUpdate } from '@/state/useClientUpdate'
import { Icon } from './ui/Icon'

/**
 * 「上次下好了安装包，要不要现在装」。
 *
 * ★ 记录是**跨重启**的（主进程存在 updates/ 里，读的时候会顺手校验文件还在、大小没变、
 *   目标版本仍比当前新），所以这里拿到的就是「真能装的那一份」，界面不必再判断。
 * ★ 「立即安装」只拉起系统安装程序并退出本应用 —— 应用不替换自身二进制。
 *   用户在安装器里取消，下次启动的还是旧版本。
 */
export function PendingUpdateModal() {
  const pending = useClientUpdate((state) => state.pending)
  const installing = useClientUpdate((state) => state.installing)
  const installPending = useClientUpdate((state) => state.installPending)
  const dismiss = useClientUpdate((state) => state.dismissPending)

  if (!pending) return null

  const size = pending.size > 0 ? `${(pending.size / 1024 / 1024).toFixed(1)} MB` : ''

  return (
    <div className="fixed inset-0 z-[330] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[var(--mask)]" aria-hidden="true" />
      <div
        className="relative w-[360px] max-w-full rounded-[11px] border border-solid border-line bg-surface p-4 shadow-[0_20px_48px_rgba(20,18,40,.26)]"
        role="dialog"
        aria-label="安装更新"
      >
        <div className="mb-1.5 flex items-center gap-2">
          <Icon name="i-sparkles" className="h-4 w-4 text-accent" />
          <b className="text-[12.5px] font-bold text-ink">新版本已经下好了</b>
        </div>
        <p className="m-0 mb-3 text-[10px] leading-[1.7] text-ink-2">
          {pending.name || pending.path}
          {size ? ` · ${size}` : ''}
          <br />
          上次下载的 {pending.version} 安装包还在。立即安装会打开系统安装程序并退出本应用。
        </p>
        <div className="flex items-center justify-end gap-1.5">
          <button className="btn-soft" onClick={dismiss}>
            稍后
          </button>
          <button className="btn-solid" disabled={installing} onClick={() => void installPending()}>
            {installing ? '正在打开安装程序…' : '立即安装'}
          </button>
        </div>
      </div>
    </div>
  )
}
