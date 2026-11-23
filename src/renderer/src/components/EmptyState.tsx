import type { ReactNode } from 'react'

import { Icon } from './ui/Icon'

/**
 * 空态 / 错误态 / 首次使用提示共用的一块。
 *
 * 文案只写本应用真能做到的事（「在设置里配置扫描目录」而不是「稍后会自动收录」）——
 * 一句做不到的暗示，用户会照着找一圈。
 */
export function EmptyState({
  icon = 'i-disc',
  title,
  description,
  action
}: {
  icon?: string
  title: string
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <Icon name={icon} className="h-7 w-7 text-ink-3" />
      <div className="text-[12px] font-semibold text-ink-2">{title}</div>
      {description ? (
        <div className="max-w-[420px] text-[10.5px] leading-[1.7] text-ink-3">{description}</div>
      ) : null}
      {action}
    </div>
  )
}
