import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-[150ms] h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

export function WinTopBar({
  onTheme,
  onSettings,
  onGotoMini,
  onGotoExtended
}: {
  onTheme: () => void
  onSettings: () => void
  onGotoMini: () => void
  onGotoExtended: () => void
}) {
  return (
    <div className="win-topbar titlebar items-center bg-surface border-line border-b flex gap-3.5 h-11 relative px-3.5 py-0">
      <div className="titlebar-content relative flex min-w-0 flex-1 items-center gap-3.5">
        <div className="brand-mark bg-[image:var(--logo-url)] bg-center bg-no-repeat bg-contain flex-none h-5 w-5"></div>
        <div className="win-logo items-center flex text-[12px] font-semibold gap-2 whitespace-nowrap">
          SONGLOFT
        </div>
        <div className="segment [&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-[11px] [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-[5px] [&_button]:whitespace-nowrap items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-[7px]">
          <button className="active">音乐</button>
          <button onClick={onGotoExtended}>扩展 →</button>
        </div>
        <div className="topbar-mid @container/mid relative flex flex-1 items-center justify-center self-stretch min-w-0">
          <div className="search [&_.icon]:h-[13px] [&_.icon]:w-[13px] @max-[299px]/mid:hidden items-center bg-surface-2 text-ink-3 flex gap-[7px] h-6.5 px-2.5 rounded-md w-1/2 min-w-[150px]">
            <Icon name="i-search" />
            <span className="min-w-0 truncate">搜索歌曲、歌手、歌单</span>
          </div>
          <Tooltip content="搜索">
            <button className="icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 duration-[150ms] h-6.5 hidden hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5 @max-[299px]/mid:grid absolute right-0 top-1/2 -translate-y-1/2">
              <Icon name="i-search" />
            </button>
          </Tooltip>
        </div>
        <Tooltip content="换肤">
          <button className={ICON_BTN} onClick={onTheme}>
            <Icon name="i-palette" />
          </button>
        </Tooltip>
        <Tooltip content="设置">
          <button className={ICON_BTN} onClick={onSettings}>
            <Icon name="i-gear" />
          </button>
        </Tooltip>
        <Tooltip content="切换到迷你播放器">
          <button className={ICON_BTN} onClick={onGotoMini}>
            <Icon name="i-pip" />
          </button>
        </Tooltip>
        <div className="win-ctrls [&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:text-ink-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-[5px] [&_button]:w-6 items-center flex gap-0.5 ml-0.5">
          <Tooltip content="最小化">
            <button onClick={() => void window.songloft.window.minimize()}>
              <Icon name="i-min" />
            </button>
          </Tooltip>
          <Tooltip content="最大化">
            <button onClick={() => void window.songloft.window.toggleMaximize()}>
              <Icon name="i-max" />
            </button>
          </Tooltip>
          <Tooltip content="关闭">
            <button className="close" onClick={() => void window.songloft.window.close()}>
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>
      </div>
      <div aria-hidden className="titlebar-drag absolute inset-0 z-20" />
    </div>
  )
}
