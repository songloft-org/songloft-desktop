import type { ReactNode } from 'react'

/**
 * 弹窗里共用的「标题 + 值」统计行。
 *
 * 设置页的两个检查更新弹窗与启动时的待安装提示都要摆同一张表（当前/最新版本、安装包、大小…），
 * 之前只在 SettingsPanel 内部有一份；待安装提示在 App 根上，复制一份样式必然漂移，所以提到原语层。
 */
export function StatRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line py-1 text-body text-ink-2 last:border-b-0">
      <span className="flex-none">{label}</span>
      <span className="min-w-0 truncate text-right text-ink">{value}</span>
    </div>
  )
}
