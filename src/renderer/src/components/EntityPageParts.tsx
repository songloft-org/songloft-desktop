import type { ReactNode } from 'react'

import type { AlbumGroup } from '@/lib/entity'

import { CoverImg } from './ui/CoverImg'
import { Icon } from './ui/Icon'

/* 歌手页 / 专辑页共用的几块：返回链、封面、空态、页脚、专辑卡。
   版式落在 theme.css 的 .entity-* 语义类里（图标尺寸也必须走 CSS —— lint:class 不允许
   新增 `[&_.icon]` 后代变体），组件里只留布局原子。 */

export function EntityBack({ onClick, label = '返回' }: { onClick: () => void; label?: string }) {
  return (
    <button className="entity-back" onClick={onClick}>
      <Icon name="i-back" />
      <span>{label}</span>
    </button>
  )
}

/**
 * 实体封面：有真图用 CoverImg；没有则露品牌渐变（gradOf）与首字母。
 * `round` = 歌手页的圆形头像，专辑页用方角卡片。
 */
export function EntityCover({
  cover,
  grad,
  initial,
  round = false
}: {
  cover: string | null
  grad: 'g1' | 'g2' | 'g3' | 'g4'
  initial: string
  round?: boolean
}) {
  return (
    <span className={`entity-cv ${cover ? 'bg-surface-2' : grad}${round ? ' round' : ''}`}>
      {cover ? <CoverImg raw={cover} width={256} /> : <span className="entity-ini">{initial}</span>}
    </span>
  )
}

/** 空态：与曲库 / 歌单同一套语气（大图标 + 一句结论 + 一句怎么改），失败时多一颗重试 */
export function EntityEmpty({
  icon,
  title,
  hint,
  onRetry
}: {
  icon: string
  title: string
  hint: string
  onRetry?: () => void
}) {
  return (
    <div className="entity-empty" role={onRetry ? 'alert' : undefined}>
      <Icon name={icon} />
      <b>{title}</b>
      <span>{hint}</span>
      {onRetry ? (
        <button className="btn-solid" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  )
}

export function EntityFoot({ children }: { children: ReactNode }) {
  return <div className="entity-foot">{children}</div>
}

/** 歌手页的专辑横带卡：封面 + 专辑名 + 「年份 · N 首」 */
export function AlbumCard({ group, onOpen }: { group: AlbumGroup; onOpen: () => void }) {
  const meta = group.year ? `${group.year} · ${group.count} 首` : `${group.count} 首`
  return (
    <button className="entity-album" title={`${group.label} · ${meta}`} onClick={onOpen}>
      <span className={`cover${group.coverUrl ? '' : ' ' + group.grad}`}>
        {group.coverUrl ? <CoverImg raw={group.coverUrl} width={256} /> : <Icon name="i-disc" />}
      </span>
      <b>{group.label}</b>
      <span className="entity-album-meta">{meta}</span>
    </button>
  )
}
