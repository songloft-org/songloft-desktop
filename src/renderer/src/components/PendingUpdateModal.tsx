/**
 * 「新版本已下载」的启动提示。
 *
 * 它只做一件事：把用户**上一次自己下载**的那份安装包，在下次启动时再摆到他面前，
 * 由他点「立即安装」交给系统安装程序并退出应用。**不是静默自更新** —— 应用不替换自身
 * 二进制，用户在安装器里取消，当前版本照常运行（见 src/main/pending-update.ts）。
 *
 * ★ 挂在 App 根部而不是设置页里：这份记录与登录态无关，免登录（只听本地文件）那一趟
 *   也要提示。记录本身在主进程（ConfigStore），这里只是它的一个观察窗。
 * ★ 弹窗范式与设置页那两个检查更新弹窗一致（`.set-mask` / `.set-dlg` + portal 到 body），
 *   遮罩与 Esc 都能关 —— 「稍后再说」只关本次，记录仍在主进程，下次启动还会再问。
 */

import { useEffect } from 'react'
import { createPortal } from 'react-dom'

import { formatBytes, formatVersion } from '@/lib/format'
import { useClientUpdate } from '@/state/useClientUpdate'

import { Icon } from './ui/Icon'
import { StatRow } from './ui/StatRow'

export function PendingUpdateModal() {
  const pending = useClientUpdate((s) => s.pending)
  const installing = useClientUpdate((s) => s.installing)
  const install = useClientUpdate((s) => s.installPending)
  const dismiss = useClientUpdate((s) => s.dismissPending)

  useEffect(() => {
    if (!pending) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // 与其它全局 Esc（大屏 / 队列浮层）解耦：这一下只关这条提示
      event.stopPropagation()
      dismiss()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pending, dismiss])

  if (!pending) return null

  return createPortal(
    <div
      className="set-mask open"
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      <div
        className="set-dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pu-title"
        style={{ width: 'min(470px, 94vw)' }}
      >
        <div className="sd-h">
          <b id="pu-title">新版本已下载</b>
          <button className="sd-x" onClick={dismiss} aria-label="关闭">
            <Icon name="i-close" className="h-[13px] w-[13px]" />
          </button>
        </div>

        <div className="mb-2.5 flex flex-col">
          <StatRow label="新版本" value={formatVersion(pending.version)} />
          <StatRow
            label="安装包"
            value={
              pending.size > 0 ? `${pending.name} · ${formatBytes(pending.size)}` : pending.name
            }
          />
        </div>

        <p className="sd-p mb-0 mt-1.5">
          这个安装包在上次下载时已经保存到「下载」目录。点「立即安装」会启动系统安装程序，
          随后应用会关闭；由安装程序引导你完成安装 —— 应用不会自己替换自身的二进制。
        </p>
        <p className="sd-p mb-0 mt-1.5">
          在安装器里取消不会影响当前版本，下次启动照常使用旧版本；装完再打开应用即可。
        </p>

        <div className="sd-f">
          <button className="btn-soft" disabled={installing} onClick={dismiss}>
            稍后再说
          </button>
          <button className="lib-primary" disabled={installing} onClick={() => void install()}>
            <Icon
              name={installing ? 'i-refresh' : 'i-download'}
              className={`h-3 w-3${installing ? ' animate-spin' : ''}`}
            />
            {installing ? '正在启动安装程序…' : '立即安装'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
