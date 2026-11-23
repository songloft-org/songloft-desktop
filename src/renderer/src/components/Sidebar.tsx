import type { NativeRoute } from '@/state/useUi'
import { regularPlaylists, usePlaylists } from '@/state/usePlaylists'
import { useUi } from '@/state/useUi'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const NAV =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-[rgba(127,119,221,.07)] [&:hover:not(.active)]:text-ink [&_.icon]:h-[15px] [&_.icon]:w-[15px] cursor-pointer items-center text-ink-2 flex duration-[120ms] flex-none text-[11px] gap-[9px] px-[9px] py-[7px] rounded-md transition-all'

const PLAYLIST_ITEM =
  '[&_.swatch]:flex-none [&_.swatch]:h-3.5 [&_.swatch]:rounded-[3px] [&_.swatch]:w-3.5 cursor-pointer items-center text-ink-2 flex duration-[120ms] flex-none text-[11px] gap-2 hover:bg-[rgba(127,119,221,.07)] hover:text-ink px-[9px] py-1.5 rounded-md transition-all whitespace-nowrap'

const NAV_ITEMS = [
  { id: 'home', label: '首页', icon: 'i-home' },
  { id: 'library', label: '曲库', icon: 'i-library' },
  { id: 'playlists', label: '歌单', icon: 'i-list-music' },
  { id: 'favorites', label: '我的收藏', icon: 'i-heart' },
  { id: 'recent', label: '最近播放', icon: 'i-clock' }
] as const

export type NavId = (typeof NAV_ITEMS)[number]['id']

/** 侧栏高亮：这几条路由落到同一项上（曲库的四个来源、歌单详情、搜索都在「曲库 / 歌单」之下） */
function navOf(route: NativeRoute): NavId | null {
  switch (route.name) {
    case 'home':
      return 'home'
    case 'library':
    case 'radio':
    case 'folders':
      return 'library'
    case 'playlists':
    case 'playlist':
      return 'playlists'
    case 'favorites':
      return 'favorites'
    case 'recent':
      return 'recent'
    default:
      return null
  }
}

/**
 * 左侧侧栏：五项导航 + 「我的歌单」。
 *
 * 设置与扩展都**不在**这里：设置由顶栏齿轮打开，扩展走标题栏的分段入口。
 * ★ 原型侧栏只有「五项导航 + 我的歌单」，没有服务器身份块 —— 严格 1:1 下不在这里
 *   放「连接服务器」入口（登录状态只在设置页「常规」里）。
 */
export function Sidebar() {
  const route = useUi((state) => state.nativeRoute)
  const navigate = useUi((state) => state.navigate)
  const playlists = usePlaylists((state) => state.playlists)

  const active = navOf(route)
  const mine = regularPlaylists(playlists)

  return (
    <aside className="sidebar bg-surface-2 border-line border-r flex flex-none flex-col gap-0.5 overflow-hidden pb-2.5 pt-3 px-2.5 w-[190px]">
      {NAV_ITEMS.map((item) => (
        <div
          key={item.id}
          className={`nav-item ${NAV}${active === item.id ? ' active' : ''}`}
          data-pane={item.id}
          role="button"
          tabIndex={0}
          onClick={() => navigate({ name: item.id })}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') navigate({ name: item.id })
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
            onClick={() => navigate({ name: 'playlists' })}
          >
            <Icon name="i-plus" />
          </button>
        </Tooltip>
      </div>

      <div className="side-list scroll flex flex-1 flex-col gap-0.5 -mr-2.5 min-h-0 overflow-x-hidden overflow-y-auto pr-0">
        {mine.length === 0 ? (
          <div className="px-[9px] py-1.5 text-[10px] leading-[1.55] text-ink-3">还没有歌单</div>
        ) : (
          mine.map((playlist) => (
            <div
              key={playlist.id}
              className={`${PLAYLIST_ITEM}${route.name === 'playlist' && route.id === playlist.id ? ' bg-accent-soft text-accent' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => navigate({ name: 'playlist', id: playlist.id })}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  navigate({ name: 'playlist', id: playlist.id })
                }
              }}
            >
              <span className="swatch g2" />
              <span className="min-w-0 truncate">{playlist.name}</span>
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
