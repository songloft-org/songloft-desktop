import { useCallback, useEffect, useRef, useState } from 'react'

import { useDismissOnOutside } from '@/lib/use-dismiss-on-outside'

import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/**
 * 歌手页 / 专辑页列表上方的工具条：右侧一组「排序 + 视图切换」。
 *
 * ★ 版式一律走 theme.css 的 `.entity-*` 语义类：`.dd-menu` / `.dd-item` / `.vsw` 那套
 *   超长原子串常量受 lint:class 的 F 规则约束（只减不增），新页面不复制它们。
 * ★ 排序菜单的收起：点外部（useDismissOnOutside）、Esc、任意滚动（页面滚动层不是它）。
 * ★ 换歌手 / 换专辑的收起交给调用方：页面给本组件一个 `key`（实体身份键），重挂即复位。
 */
export function EntityToolbar({
  title,
  count,
  sorts,
  sortIdx,
  onSort,
  view,
  onView
}: {
  /** 左侧标题：歌手页「歌曲」、专辑页「曲目」 */
  title: string
  /** 该实体全部曲目数（与页脚「共 N 首」同源，不是已加载页数） */
  count: number
  /** [主文案, 副说明]；0 档固定是「音轨顺序」 */
  sorts: readonly (readonly [string, string])[]
  sortIdx: number
  onSort: (idx: number) => void
  view: 'list' | 'grid'
  onView: (mode: 'list' | 'grid') => void
}) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismissOnOutside(wrapRef, open, close)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    // 捕获阶段：页面外层 `.page-keep` 滚动时 fixed/absolute 浮层不跟随，直接收起
    const onScroll = () => close()
    document.addEventListener('keydown', onKey)
    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('scroll', onScroll, true)
    }
  }, [open, close])

  const cur = sorts[Math.min(Math.max(sortIdx, 0), Math.max(sorts.length - 1, 0))] ?? ['', '']

  return (
    <div className="entity-bar">
      {/* 与「专辑」区块同款的标题 + 计数，左侧；右侧仍是排序 / 视图 */}
      <div className="entity-sec-head">
        <b>{title}</b>
        <span>{count} 首</span>
      </div>
      <div className="entity-tools">
        <div ref={wrapRef} className={`entity-sort-wrap${open ? ' open' : ''}`}>
          <Tooltip content={'排序方式：' + cur[0] + '（' + cur[1] + '）'}>
            <button
              type="button"
              className="entity-sort"
              aria-label="排序方式"
              aria-haspopup="listbox"
              aria-expanded={open ? 'true' : 'false'}
              onClick={() => setOpen((v) => !v)}
            >
              <Icon name="i-sort" />
              <span>{cur[0]}</span>
              <Icon name="i-chev-down" />
            </button>
          </Tooltip>
          <div className="entity-sort-menu" role="listbox" aria-label="排序方式">
            {sorts.map(([label, hint], i) => (
              <button
                key={label + ':' + hint}
                type="button"
                role="option"
                aria-selected={i === sortIdx ? 'true' : 'false'}
                className={`entity-sort-opt${i === sortIdx ? ' on' : ''}`}
                onClick={() => {
                  onSort(i)
                  close()
                }}
              >
                <Icon name="i-check" />
                <span className="nm">{label}</span>
                <span className="hint">{hint}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="entity-view">
          <Tooltip content="列表视图">
            <button
              type="button"
              className={view === 'list' ? 'on' : ''}
              aria-label="列表视图"
              aria-pressed={view === 'list' ? 'true' : 'false'}
              onClick={() => onView('list')}
            >
              <Icon name="i-list-music" />
            </button>
          </Tooltip>
          <Tooltip content="缩略图视图">
            <button
              type="button"
              className={view === 'grid' ? 'on' : ''}
              aria-label="缩略图视图"
              aria-pressed={view === 'grid' ? 'true' : 'false'}
              onClick={() => onView('grid')}
            >
              <Icon name="i-grid" />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  )
}
