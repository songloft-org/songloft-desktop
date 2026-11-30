import { useEffect, useMemo } from 'react'

import { navItems, type PaneId } from '@/lib/data'
import { gradOf } from '@/lib/grad-of'
import { useAuth } from '@/state/useAuth'
import { usePlaylistCreate } from '@/state/usePlaylistCreate'
import { regularPlaylists, usePlaylists } from '@/state/usePlaylists'
import { CoverImg } from './ui/CoverImg'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const NAV =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-[rgba(127,119,221,.07)] [&:hover:not(.active)]:text-ink [&_.icon]:h-[15px] [&_.icon]:w-[15px] cursor-pointer items-center text-ink-2 flex duration-150 flex-none text-ui gap-[9px] px-[9px] py-[7px] rounded-md transition-all'

const PLAYLIST_ITEM =
  '[&_.swatch]:flex-none [&_.swatch]:h-3.5 [&_.swatch]:rounded-ctl [&_.swatch]:w-3.5 cursor-pointer items-center text-ink-2 flex duration-150 flex-none text-ui gap-2 hover:bg-[rgba(127,119,221,.07)] hover:text-ink px-[9px] py-1.5 rounded-md transition-all whitespace-nowrap'

export function Sidebar({
  active,
  onChange,
  onOpenPlaylist
}: {
  active: PaneId
  onChange: (id: PaneId) => void
  /** 点歌单项：进歌单页并直接打开这首歌单的详情（App 负责把请求递给 PlaylistsPane） */
  onOpenPlaylist?: (id: number) => void
}) {
  /*
   * 歌单列表 = 真实服务端数据。「我的歌单」只收用户自建的普通歌单 —— 内置收藏 / 电台收藏
   * 与其它 built_in 都不进导航（过滤口径统一走 regularPlaylists，别在组件里另写一份）。
   */
  const playlists = usePlaylists((s) => s.playlists)
  const authStatus = useAuth((s) => s.status)
  const openLogin = useAuth((s) => s.openLogin)
  const openCreate = usePlaylistCreate((s) => s.openCreate)
  const authed = authStatus === 'authenticated'
  const mine = useMemo(() => regularPlaylists(playlists), [playlists])
  // 会话就绪拉一次（load 自带在途去重与静默口径；增删改后 store 自己补齐）
  useEffect(() => {
    if (authed) void usePlaylists.getState().load({ silent: true })
  }, [authed])

  return (
    <aside className="sidebar bg-surface-2 border-line border-r flex flex-none flex-col gap-0.5 overflow-hidden pb-2.5 pt-3 px-2.5 w-[150px]">
      {/* 免登录是纯本地播放器：首页/歌单/收藏都要服务器，只留曲库与最近播放 */}
      {(authed ? navItems : navItems.filter((n) => n.id === 'library' || n.id === 'recent')).map(
        (n) => (
          <div
            key={n.id}
            className={`nav-item ${NAV}${active === n.id ? ' active' : ''}`}
            data-pane={n.id}
            onClick={() => onChange(n.id)}
          >
            <Icon name={n.icon} />
            {n.label}
          </div>
        )
      )}
      {authed ? (
        <>
          <div className="side-sep bg-line flex-none h-[1px] mb-0 mt-2 mx-[9px]"></div>
          <div className="side-group items-center text-ink-3 flex flex-none text-label gap-1.5 justify-between tracking-[.5px] pb-[5px] pl-[9px] pr-1 pt-[11px]">
            <span>我的歌单</span>
            <Tooltip content="新建歌单">
              <button
                className="side-add [&_.icon]:h-3 [&_.icon]:w-3 bg-transparent border-0 text-ink-3 grid duration-150 flex-none h-4.5 hover:bg-[rgba(127,119,221,.12)] hover:text-accent place-items-center rounded transition-all w-4.5"
                aria-label="新建歌单"
                onClick={openCreate}
              >
                <Icon name="i-plus" />
              </button>
            </Tooltip>
          </div>
          <div className="side-list [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-button]:h-0 [&::-webkit-scrollbar-button]:w-0 [&::-webkit-scrollbar-corner]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-clip-padding-box [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-0.5 [&::-webkit-scrollbar-thumb]:duration-200 [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:transition-[background] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-[7px] flex flex-1 flex-col gap-0.5 hover:[&::-webkit-scrollbar-thumb]:bg-[rgba(120,115,140,.34)] hover:[&::-webkit-scrollbar-track]:bg-[rgba(120,115,140,.08)] hover:[scrollbar-color:rgba(120,115,140,.34)_transparent] -mr-2.5 min-h-0 overflow-x-hidden overflow-y-auto pr-0 [scrollbar-color:transparent_transparent] [scrollbar-width:thin]">
            {mine.map((p) => (
              <div
                key={p.id}
                className={PLAYLIST_ITEM}
                data-pl={p.id}
                title={p.name}
                onClick={() => (onOpenPlaylist ? onOpenPlaylist(p.id) : onChange('playlists'))}
              >
                {/* 有服务端封面用真图（CoverImg 失败自动隐藏），否则色块按歌单名散列到品牌渐变 */}
                <span className={`swatch ${gradOf(p.name)} relative overflow-hidden`}>
                  {p.cover_url ? <CoverImg raw={p.cover_url} width={96} /> : null}
                </span>
                <span className="truncate">{p.name}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          {/* 免登录模式下这一区没有歌单可列，改成「怎么回到服务器」那一句 ——
              它与上面的歌单区占同一块会伸缩的空间，所以在两种模式下侧栏的版式一致 */}
          <div className="side-sep bg-line flex-none h-[1px] mb-0 mt-2 mx-[9px]"></div>
          <div className="items-start flex flex-1 flex-col gap-2 px-[9px] pt-[11px] text-ink-3 leading-[1.7] text-label">
            免登录模式
            <br />
            本地文件可直接播放
            <br />
            服务器曲库需连接服务器
          </div>
          <div className={`nav-item ${NAV}`} title="连接服务器" onClick={openLogin}>
            <Icon name="i-wifi" />
            连接服务器
          </div>
        </>
      )}
    </aside>
  )
}
