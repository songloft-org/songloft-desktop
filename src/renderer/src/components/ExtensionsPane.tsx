import { useEffect, useRef } from 'react'
import { ExtensionsManage } from './ExtensionsManage'
import { ExtensionsStore } from './ExtensionsStore'
import type { InstalledExt } from '@/lib/extensions'
/** 扩展页的两个视图：管理是本页，商店是它下面的一层（从管理页右上角进入，原路返回） */
export type ExtView = 'manage' | 'store'

/**
 * 扩展页外壳：视图状态由调用方持有（跨屏切换后仍显示上次打开的视图；没打开过
 * 则落在管理页）。商店不进侧边栏：它是管理页下面的一层，唯一入口在
 * 管理页页头右上角，唯一退路是商店页头左上角的「扩展管理」。
 * 嵌入在扩展模式内容区域渲染（铺满标题栏以下），不是普通内容 pane。
 * 已装列表（exts）也由调用方持有：标题栏扩展 tab 与列表行共用一份数据，
 * 「显示在导航栏」开关改的是同一处状态。
 * 本层是最外滚动容器（管理/商店共用）：-mr-4 吃掉父级的 pr-4 让滚动条
 * 贴住窗体右缘，pr-4 把内容右边界补回原位；滚动条样式见 theme.css .ext-scroll。
 */
export function ExtensionsPane({
  view,
  onView,
  exts,
  onExts
}: {
  view: ExtView
  onView: (v: ExtView) => void
  exts: InstalledExt[]
  onExts: (update: (prev: InstalledExt[]) => InstalledExt[]) => void
}) {
  // 最外层滚动：管理/商店两页共用这一层滚（页头与工具栏随内容滚走）；
  // 切视图回到顶部，别把商店的滚动位置带进管理页
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [view])

  return (
    <div
      ref={scrollRef}
      className="ext-scroll -mr-4 flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto pr-4 relative"
      data-pane="extensions"
    >
      {view === 'store' ? (
        <ExtensionsStore onBack={() => onView('manage')} />
      ) : (
        <ExtensionsManage exts={exts} onExts={onExts} onOpenStore={() => onView('store')} />
      )}
    </div>
  )
}
