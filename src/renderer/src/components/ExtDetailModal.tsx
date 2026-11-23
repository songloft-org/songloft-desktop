import { useEffect } from 'react'

import type { JSPlugin } from '@shared/plugin'
import { toneStyle } from '@/lib/extension-view'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/** 敏感权限：可触达扩展沙箱之外（网络 / 文件 / 命令执行） —— 用警示色标出来 */
const SENSITIVE = new Set(['network', 'http', 'fs', 'file', 'exec', 'shell', 'command', 'process'])

/**
 * 扩展详情：完整权限清单是主角，顺带收容列表行里放不下的 meta。
 *
 * ★ 弹窗挂在组件树里（不是 portal）：它只盖住扩展内容面，
 *   而扩展面本身已经是整窗的一块，portal 到 .win 只会多一层定位。
 */
export function ExtDetailModal({ plugin, onClose }: { plugin: JSPlugin; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const meta: [string, string | null][] = [
    ['作者', plugin.author || null],
    ['许可证', plugin.license || null],
    ['最低宿主版本', plugin.minHostVersion ? `≥ ${plugin.minHostVersion}` : null],
    ['入口', plugin.entryPath],
    ['渲染引擎', plugin.renderEngine || null],
    ['最近更新', plugin.updatedAt ? plugin.updatedAt.slice(0, 10) : null]
  ]

  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center bg-[rgba(30,27,48,.26)] p-3.5"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="bg-surface border-line border-solid border flex max-h-full w-[358px] max-w-full flex-col gap-2.5 overflow-y-auto rounded-xl px-[17px] pb-[13px] pt-[15px] shadow-[0_20px_48px_rgba(20,18,40,.26)]"
        role="dialog"
        aria-modal="true"
        aria-label={plugin.name}
      >
        <div className="mb-[1px] flex items-center gap-2">
          <span
            className="grid h-6 w-6 flex-none place-items-center rounded-[6px] text-[10px] font-bold text-white"
            style={toneStyle((plugin.name.charCodeAt(0) * 37) % 360)}
          >
            {plugin.name.slice(0, 1)}
          </span>
          <b className="min-w-0 truncate text-[13px] font-bold tracking-[.2px] text-ink">
            {plugin.name}
          </b>
          <span className="flex-1" />
          <Tooltip content="关闭">
            <button
              className="grid h-5.5 w-5.5 place-items-center rounded-[5px] text-ink-3 transition-all duration-[120ms] hover:bg-surface-2 hover:text-ink [&_.icon]:h-[13px] [&_.icon]:w-[13px]"
              onClick={onClose}
            >
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="ext-badge">v{plugin.version}</span>
          {plugin.renderEngine ? <span className="ext-badge">{plugin.renderEngine}</span> : null}
          {plugin.status === 'error' ? <span className="ext-badge warn">运行异常</span> : null}
        </div>

        {plugin.description ? (
          <div className="text-[10.5px] leading-[1.55] text-ink-2 [overflow-wrap:anywhere]">
            {plugin.description}
          </div>
        ) : null}

        <div className="border-line border-solid border-t flex flex-col gap-[5px] pt-2.5">
          {plugin.homepage ? (
            <div className="flex items-baseline gap-2 text-[10.5px]">
              <span className="w-[72px] flex-none font-semibold text-ink-3">主页</span>
              <a
                className="text-accent [overflow-wrap:anywhere] hover:underline"
                href={plugin.homepage}
                target="_blank"
                rel="noreferrer"
              >
                {plugin.homepage}
              </a>
            </div>
          ) : null}
          {meta
            .filter(([, value]) => value !== null)
            .map(([key, value]) => (
              <div key={key} className="flex items-baseline gap-2 text-[10.5px]">
                <span className="w-[72px] flex-none font-semibold text-ink-3">{key}</span>
                <span className="min-w-0 text-ink-2 [overflow-wrap:anywhere]">{value}</span>
              </div>
            ))}
        </div>

        {plugin.permissions.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[10.5px] font-semibold text-ink-3">
              权限 · {plugin.permissions.length} 项
            </span>
            <div className="flex flex-wrap gap-1">
              {plugin.permissions.map((permission) => (
                <span
                  key={permission}
                  className={`rounded-[6px] border border-solid px-1.5 py-[2px] font-mono text-[10px] ${
                    SENSITIVE.has(permission)
                      ? 'border-[rgba(217,112,107,.4)] bg-[rgba(217,112,107,.08)] text-[#C8625C]'
                      : 'border-line bg-surface-2 text-ink-2'
                  }`}
                >
                  {permission}
                </span>
              ))}
            </div>
            <span className="text-[9.5px] leading-[1.45] text-ink-3">
              橙色为敏感权限：可触达扩展沙箱之外（网络 / 文件 / 命令执行）
            </span>
          </div>
        ) : null}
      </div>
    </div>
  )
}
