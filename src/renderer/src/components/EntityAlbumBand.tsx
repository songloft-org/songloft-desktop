import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { pageCount, pageIndex, pageOffset } from '@/lib/carousel'
import type { AlbumGroup } from '@/lib/entity'
import { useDragScroll } from '@/lib/use-drag-scroll'

import { AlbumCard } from './EntityPageParts'

/** 系统开了「减少动态效果」时，点分页点直接跳（与 BigScreen / QueuePanel 同口径） */
const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

/**
 * 歌手页的「专辑」横带：无滚动条，鼠标可拖拽，底部按屏给分页点。
 *
 * ★ 页 = 一屏（容器 clientWidth），不是一张卡：分页点给「翻一屏」的入口，
 *   拖拽仍是自由滑动，两者互不抢占。
 * ★ 只有真的溢出（pages > 1）才给抓手光标与分页点 —— 两账专辑时不该出现死控件。
 * ★ 布局与卡片本身完全没变：.entity-band 内仍是 .entity-album 按钮（e2e 锚点不动）。
 * ★ 换歌手由调用方传 key 重挂（滚动位置与当前页一起归零）。
 */
export function EntityAlbumBand({
  albums,
  onOpen
}: {
  albums: readonly AlbumGroup[]
  onOpen: (group: AlbumGroup) => void
}) {
  const bandRef = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState(1)
  const [page, setPage] = useState(0)
  const { dragging, handlers } = useDragScroll(pages > 1)

  const measure = useCallback(() => {
    const el = bandRef.current
    if (!el) return
    const next = pageCount(el.scrollWidth, el.clientWidth)
    setPages((prev) => (prev === next ? prev : next))
    setPage(pageIndex(el.scrollLeft, el.clientWidth, next, el.scrollWidth))
  }, [])

  // 初次挂载 + 容器尺寸变化 + 内容变化都要重算：隐藏的页面槽是 0 宽（此时只有 1 页）
  useLayoutEffect(() => {
    const el = bandRef.current
    if (!el) return
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measure())
    observer.observe(el)
    return () => observer.disconnect()
  }, [measure, albums])

  // 滚动只做一次 rAF 合帧的纯算术，不读布局、不每帧 setState
  useEffect(() => {
    const el = bandRef.current
    if (!el) return
    let raf = 0
    const onScroll = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const current = bandRef.current
        if (!current) return
        setPage(
          pageIndex(
            current.scrollLeft,
            current.clientWidth,
            pageCount(current.scrollWidth, current.clientWidth),
            current.scrollWidth
          )
        )
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])

  const goPage = (target: number) => {
    const el = bandRef.current
    if (!el) return
    el.scrollTo({
      left: pageOffset(target, el.clientWidth, el.scrollWidth),
      behavior: prefersReducedMotion() ? 'auto' : 'smooth'
    })
  }

  return (
    <>
      <div
        ref={bandRef}
        className={`entity-band${pages > 1 ? ' is-scrollable' : ''}${dragging ? ' dragging' : ''}`}
        {...handlers}
      >
        {albums.map((group) => (
          <AlbumCard key={group.name || group.label} group={group} onOpen={() => onOpen(group)} />
        ))}
      </div>
      {pages > 1 ? (
        <div className="entity-band-dots">
          {Array.from({ length: pages }, (_, i) => (
            <button
              key={i}
              type="button"
              className={`entity-dot${i === page ? ' on' : ''}`}
              aria-label={`第 ${i + 1} 页`}
              aria-current={i === page ? 'true' : undefined}
              onClick={() => goPage(i)}
            />
          ))}
        </div>
      ) : null}
    </>
  )
}
