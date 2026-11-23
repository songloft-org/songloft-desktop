import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const NAV =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-[rgba(127,119,221,.07)] [&:hover:not(.active)]:text-ink [&_.icon]:h-[15px] [&_.icon]:w-[15px] cursor-pointer items-center text-ink-2 flex duration-[120ms] flex-none text-[11px] gap-[9px] px-[9px] py-[7px] rounded-md transition-all'

const PLAYLIST_ITEM =
  '[&_.swatch]:flex-none [&_.swatch]:h-3.5 [&_.swatch]:rounded-[3px] [&_.swatch]:w-3.5 cursor-pointer items-center text-ink-2 flex duration-[120ms] flex-none text-[11px] gap-2 hover:bg-[rgba(127,119,221,.07)] hover:text-ink px-[9px] py-1.5 rounded-md transition-all whitespace-nowrap'

/** 原生面的路由。侧栏那五项共用一条（它们不带参数），搜索与设置各带自己的载荷 */
export type NativeRoute =
  | { name: 'home' | 'library' | 'playlists' | 'favorites' | 'recent' }
  | { name: 'search'; query: string }
  | { name: 'settings' }
  | { name: 'login' }

const NAV_ITEMS = [
  { id: 'home', label: '首页', icon: 'i-home' },
  { id: 'library', label: '曲库', icon: 'i-library' },
  { id: 'playlists', label: '歌单', icon: 'i-list-music' },
  { id: 'favorites', label: '我的收藏', icon: 'i-heart' },
  { id: 'recent', label: '最近播放', icon: 'i-clock' }
] as const

export type NavId = (typeof NAV_ITEMS)[number]['id']

export interface SidebarPlaylist {
  id: number
  name: string
  /** 无封面时的渐变底（g1..g4），与服务端封面二选一 */
  cover?: string | null
}

/**
 * 左侧侧栏：五项导航 + 「我的歌单」列表。
 *
 * 设置与扩展都**不在**这里：设置由顶栏齿轮打开，扩展走标题栏的「扩展」入口 ——
 * 侧栏只放「去哪一页」，不做系统入口的收纳盒。
 */
export function Sidebar({
  active,
  onNavigate,
  playlists,
  onPlaylist,
  onNewPlaylist
}: {
  active: NativeRoute['name']
  onNavigate: (id: NavId) => void
  playlists: readonly SidebarPlaylist[]
  onPlaylist: (id: number) => void
  onNewPlaylist: () => void
}) {
  return (
    <aside className="sidebar bg-surface-2 border-line border-r flex flex-none flex-col gap-0.5 overflow-hidden pb-2.5 pt-3 px-2.5 w-[190px]">
      {NAV_ITEMS.map((item) => (
        <div
          key={item.id}
          className={`nav-item ${NAV}${active === item.id ? ' active' : ''}`}
          data-pane={item.id}
          role="button"
          tabIndex={0}
          onClick={() => onNavigate(item.id)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') onNavigate(item.id)
          }}
        >
          <Icon name={item.icon} />
          {item.label}
        </div>
      ))}

      <div className="side-sep bg-line flex-none h-[1px] mb-0 mt-2 mx-[9px]" />

      <div className="side-group items-center text-ink-3 flex flex-none text-[10px] gap-1.5 justify-between tracking-[.5px] pb-[5px] pl-[9px] pr-1 pt-[11px]">
        <span>我的歌单</span>
        <Tooltip content="新建歌单">
          <button
            className="side-add [&_.icon]:h-3 [&_.icon]:w-3 bg-transparent border-0 text-ink-3 grid duration-[120ms] flex-none h-4.5 hover:bg-[rgba(127,119,221,.12)] hover:text-accent place-items-center rounded transition-all w-4.5"
            onClick={onNewPlaylist}
          >
            <Icon name="i-plus" />
          </button>
        </Tooltip>
      </div>

      <div className="side-list scroll flex flex-1 flex-col gap-0.5 -mr-2.5 min-h-0 overflow-x-hidden overflow-y-auto pr-0">
        {playlists.length === 0 ? (
          <div className="px-[9px] py-1.5 text-[10px] leading-[1.55] text-ink-3">还没有歌单</div>
        ) : (
          playlists.map((playlist) => (
            <div
              key={playlist.id}
              className={PLAYLIST_ITEM}
              role="button"
              tabIndex={0}
              onClick={() => onPlaylist(playlist.id)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') onPlaylist(playlist.id)
              }}
            >
              <span className={`swatch ${playlist.cover ?? 'g2'}`} />
              <span className="min-w-0 truncate">{playlist.name}</span>
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
