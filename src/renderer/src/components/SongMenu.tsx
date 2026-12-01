import { Fragment, type RefObject } from 'react'

import type { Song } from '@shared/types'
import { RMH, RMI } from '@/lib/wbui'

import { menuKeys, useRmenu, type RmenuState } from './rmenu'
import { Icon } from './ui/Icon'

/**
 * 歌曲右键菜单（歌手页 / 专辑页共用）。
 *
 * ★ 只管**渲染与定位**：条目由页面按自己的能力拼好传进来（播放 / 入队 / 收藏 / 查看专辑…），
 *   不在这里猜测「这一页该有什么」。
 * ★ 锚点属性 `data-rmenu` / `data-rm` 与既有的四份内联菜单保持一致 —— e2e 的
 *   `.rmenu [role="menuitem"]` 与 `data-rm` 断言对这里同样成立。
 * ★ `useRmenu` 必须在 return 之前无条件调用（hooks 规则）；菜单没打开时它只挂一次空监听。
 */
export type SongMenuAction = {
  /** 同时作为 `data-rm` 锚点（e2e 与调试用），用既有口径：play / next / queue / fav / artist / album… */
  key: string
  label: string
  icon?: string
  /** 当前生效态（如「取消收藏」高亮） */
  on?: boolean
  /** 破坏性条目（红色） */
  danger?: boolean
  /** 这一条之前画分隔线（与既有菜单的 RM_SEP 同款） */
  sepBefore?: boolean
  run: () => void
}

export function SongMenu({
  menu,
  onClose,
  menuRef,
  song,
  actions,
  paneRef
}: {
  menu: RmenuState
  onClose: () => void
  menuRef: RefObject<HTMLDivElement | null>
  /** 菜单所属的歌（null = 还没选中，不渲染） */
  song: Song | null
  actions: SongMenuAction[]
  /** 传了就 clamp 到面板矩形内（歌单详情口径），不传 clamp 视口（曲库口径） */
  paneRef?: RefObject<HTMLElement | null>
}) {
  useRmenu(menu, onClose, menuRef, paneRef ? { paneRef } : undefined)
  if (!menu || !song) return null
  const title = song.artist ? `${song.title} — ${song.artist}` : song.title
  return (
    <div
      ref={menuRef}
      className="rmenu outline-none"
      role="menu"
      tabIndex={-1}
      onKeyDown={menuKeys}
      onContextMenu={(e) => e.preventDefault()}
      data-rmenu={song.id}
    >
      <div className={RMH}>{title}</div>
      {actions.map((action) => (
        <Fragment key={action.key}>
          {action.sepBefore ? <i className="rm-sep bg-line block h-[1px] mx-0.5 my-1"></i> : null}
          <button
            className={`${RMI}${action.on ? ' on' : ''}${action.danger ? ' danger' : ''}`}
            role="menuitem"
            data-rm={action.key}
            onClick={action.run}
          >
            {action.icon ? <Icon name={action.icon} /> : null}
            <span>{action.label}</span>
          </button>
        </Fragment>
      ))}
    </div>
  )
}
