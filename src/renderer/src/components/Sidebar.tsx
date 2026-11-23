import { navItems, playlists, type PaneId } from '@/lib/data'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const NAV =
  '[&.active]:bg-accent-soft [&.active]:text-accent [&.active]:font-semibold [&:hover:not(.active)]:bg-[rgba(127,119,221,.07)] [&:hover:not(.active)]:text-ink [&_.icon]:h-[15px] [&_.icon]:w-[15px] cursor-pointer items-center text-ink-2 flex duration-[120ms] flex-none text-[11px] gap-[9px] px-[9px] py-[7px] rounded-md transition-all'

const PLAYLIST_ITEM =
  '[&_.swatch]:flex-none [&_.swatch]:h-3.5 [&_.swatch]:rounded-[3px] [&_.swatch]:w-3.5 cursor-pointer items-center text-ink-2 flex duration-[120ms] flex-none text-[11px] gap-2 hover:bg-[rgba(127,119,221,.07)] hover:text-ink px-[9px] py-1.5 rounded-md transition-all whitespace-nowrap'

export function Sidebar({ active, onChange }: { active: PaneId; onChange: (id: PaneId) => void }) {
  return (
    <aside className="sidebar bg-surface-2 border-line border-r flex flex-none flex-col gap-0.5 overflow-hidden pb-2.5 pt-3 px-2.5 w-[150px]">
      {navItems.map((n) => (
        <div
          key={n.id}
          className={`nav-item ${NAV}${active === n.id ? ' active' : ''}`}
          data-pane={n.id}
          onClick={() => onChange(n.id)}
        >
          <Icon name={n.icon} />
          {n.label}
        </div>
      ))}
      <div className="side-sep bg-line flex-none h-[1px] mb-0 mt-2 mx-[9px]"></div>
      <div className="side-group items-center text-ink-3 flex flex-none text-[10px] gap-1.5 justify-between tracking-[.5px] pb-[5px] pl-[9px] pr-1 pt-[11px]">
        <span>我的歌单</span>
        <Tooltip content="新建歌单">
          <button className="side-add [&_.icon]:h-3 [&_.icon]:w-3 bg-transparent border-0 text-ink-3 grid duration-[120ms] flex-none h-4.5 hover:bg-[rgba(127,119,221,.12)] hover:text-accent place-items-center rounded transition-all w-4.5">
            <Icon name="i-plus" />
          </button>
        </Tooltip>
      </div>
      <div className="side-list [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-button]:h-0 [&::-webkit-scrollbar-button]:w-0 [&::-webkit-scrollbar-corner]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-clip-padding-box [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-0.5 [&::-webkit-scrollbar-thumb]:duration-[180ms] [&::-webkit-scrollbar-thumb]:rounded [&::-webkit-scrollbar-thumb]:transition-[background] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-[7px] flex flex-1 flex-col gap-0.5 hover:[&::-webkit-scrollbar-thumb]:bg-[rgba(120,115,140,.34)] hover:[&::-webkit-scrollbar-track]:bg-[rgba(120,115,140,.08)] hover:[scrollbar-color:rgba(120,115,140,.34)_transparent] -mr-2.5 min-h-0 overflow-x-hidden overflow-y-auto pr-0 [scrollbar-color:transparent_transparent] [scrollbar-width:thin]">
        {playlists.map((p) => (
          <div key={p.name} className={PLAYLIST_ITEM}>
            <span className={`swatch ${p.cover}`}></span>
            {p.name}
          </div>
        ))}
      </div>
    </aside>
  )
}
