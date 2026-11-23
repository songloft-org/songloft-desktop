import { useEffect } from 'react'

import { useDlna } from '@/state/dlna'
import { usePlayer } from '@/state/usePlayer'
import { Icon } from './ui/Icon'

/**
 * 投送到网络音箱（DLNA）。
 *
 * 一个框里摆三样：本机播放 + 每台设备 + 当前出口的标记。切换出口只在这一个地方点 ——
 * 底栏那颗按钮无论投送与否都只是打开它（「取消投送」有副作用，不该藏在随状态换语义的钮上）。
 */
export function DlnaDialog() {
  const open = useDlna((state) => state.dialogOpen)
  const close = useDlna((state) => state.closeDialog)
  const devices = useDlna((state) => state.devices)
  const discovering = useDlna((state) => state.discovering)
  const busy = useDlna((state) => state.busy)
  const error = useDlna((state) => state.error)
  const active = useDlna((state) => state.activeDevice)
  const loadDevices = useDlna((state) => state.loadDevices)
  const castTo = useDlna((state) => state.castTo)
  const disconnect = useDlna((state) => state.disconnect)
  const player = usePlayer()

  useEffect(() => {
    if (!open) return
    void loadDevices()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, loadDevices, close])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[310] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[var(--mask)]" onClick={close} aria-hidden="true" />
      <div
        className="relative flex w-[400px] max-w-full flex-col gap-3 rounded-[11px] border border-solid border-line bg-surface p-4 shadow-[0_20px_48px_rgba(20,18,40,.26)]"
        role="dialog"
        aria-label="投送到音箱"
      >
        <div className="flex items-center justify-between">
          <b className="text-[12.5px] font-bold text-ink">投送到音箱</b>
          <button
            className="grid h-[22px] w-[22px] place-items-center rounded-[5px] text-ink-3 hover:bg-surface-2 hover:text-ink"
            onClick={close}
            aria-label="关闭"
          >
            ×
          </button>
        </div>

        <p className="m-0 text-[9.5px] leading-[1.6] text-ink-3">
          设备通过局域网 SSDP 发现，大约 3 秒一轮。投送期间底栏的音量滑条控制的是**音箱**的音量。
        </p>

        {error ? <div className="text-[10px] text-danger">{error}</div> : null}

        <div className="flex flex-col gap-1">
          <button
            className={`flex items-center gap-2 rounded-md border border-solid px-2.5 py-2 text-left transition-colors ${
              active ? 'border-line hover:bg-surface-2' : 'border-accent-soft bg-accent-soft'
            }`}
            onClick={() => void disconnect()}
          >
            <Icon name="i-volume" className="h-3.5 w-3.5 text-ink-2" />
            <span className="flex-1 text-[10.5px] font-medium text-ink">本机播放</span>
            {!active ? (
              <span className="text-[9px] font-semibold text-accent">当前出口</span>
            ) : null}
          </button>

          {devices.map((device) => {
            const current = active?.id === device.id
            return (
              <button
                key={device.id}
                className={`flex items-center gap-2 rounded-md border border-solid px-2.5 py-2 text-left transition-colors ${
                  current ? 'border-accent-soft bg-accent-soft' : 'border-line hover:bg-surface-2'
                }`}
                disabled={busy}
                onClick={() => void castTo(device)}
              >
                <Icon name="i-cast" className="h-3.5 w-3.5 text-ink-2" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[10.5px] font-medium text-ink">
                    {device.name}
                  </span>
                  <span className="block truncate text-[9px] text-ink-3">
                    {device.manufacturer || device.model || device.location}
                  </span>
                </span>
                {current ? (
                  <span className="text-[9px] font-semibold text-accent">当前出口</span>
                ) : null}
              </button>
            )
          })}

          {devices.length === 0 && !discovering ? (
            <div className="py-3 text-center text-[10px] text-ink-3">
              没有发现设备。确认音箱与电脑在同一个局域网，然后点「重新发现」。
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2">
          <button
            className="btn-soft"
            disabled={discovering}
            onClick={() => void loadDevices(true)}
          >
            <Icon name="i-refresh" className="h-3 w-3" />
            {discovering ? '正在发现…' : '重新发现'}
          </button>
          <span className="text-[9px] text-ink-3">
            {player.playing ? '本机正在播放' : '本机已暂停'}
          </span>
        </div>
      </div>
    </div>
  )
}
