import type { ReactNode } from 'react'

/**
 * 阅读类页面的统一页头。
 *
 * 第一行：标题 + 副标题（左）；第二行右端：来源切换与动作钮。
 * 两个位置由页面自己填 —— 副标题与动作钮只有各自的视图才知道该说什么
 * （曲库的四份内容、歌单详情的「继续播放」…），共用一份实现即可，不必各写一套版式。
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  toolbar
}: {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode
}) {
  return (
    <div className="vhead flex flex-none flex-col gap-2">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="vh-title text-[16px] font-bold tracking-[.2px] text-ink">{title}</div>
          {subtitle ? (
            <div className="vh-sub mt-[3px] text-[10.5px] text-ink-3">{subtitle}</div>
          ) : null}
        </div>
        {actions ? <div className="flex flex-none items-center gap-1.5">{actions}</div> : null}
      </div>
      {toolbar ? <div className="flex flex-none items-center gap-2">{toolbar}</div> : null}
    </div>
  )
}
