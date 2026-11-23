import { useEffect, useState } from 'react'

import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-150 h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

const WIN_BTN =
  '[&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:text-ink-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-[5px] [&_button]:w-6 items-center flex gap-0.5 ml-0.5'

/**
 * 顶部标题栏：无边框窗口唯一常驻的拖拽区。
 *
 * 左起品牌标 + 品牌名；中间是搜索胶囊（占可用宽度一半，过窄收成图标钮）；
 * 右侧换肤、设置、迷你播放器与三颗窗口钮。窗口钮作用于**自己所在的窗口**
 * （主进程按 event.sender 认窗口），迷你窗那颗关闭只关迷你条。
 */
export function TitleBar({
  query,
  onQuery,
  onSearch,
  onTheme,
  onSettings,
  onMini
}: {
  query: string
  onQuery: (value: string) => void
  onSearch: (value: string) => void
  onTheme: () => void
  onSettings: () => void
  onMini: () => void
}) {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    let alive = true
    void window.songloft.window.getState().then((state) => {
      if (alive) setMaximized(state.maximized)
    })
    const off = window.songloft.on.windowState((state) => setMaximized(state.maximized))
    return () => {
      alive = false
      off()
    }
  }, [])

  return (
    <div className="titlebar win-topbar items-center bg-surface border-line border-b flex gap-3.5 h-11 relative px-3.5 py-0 flex-none">
      <div className="brand-mark bg-[image:var(--logo-url)] bg-center bg-no-repeat bg-contain flex-none h-5 w-5" />
      <div className="win-logo items-center flex text-[12px] font-semibold gap-2 whitespace-nowrap">
        SONGLOFT
      </div>

      <div className="topbar-mid @container/mid relative flex flex-1 items-center justify-center self-stretch min-w-0">
        <label className="search [&_.icon]:h-[13px] [&_.icon]:w-[13px] @max-[299px]/mid:hidden items-center bg-surface-2 text-ink-3 flex gap-[7px] h-6.5 px-2.5 rounded-md w-1/2 min-w-[150px]">
          <Icon name="i-search" />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSearch(query)
              if (event.key === 'Escape') onQuery('')
            }}
            placeholder="搜索歌曲、歌手、歌单"
            aria-label="搜索"
            className="h-full min-w-0 flex-1 border-0 bg-transparent text-[11px] text-ink outline-none placeholder:text-ink-3"
          />
        </label>
        <Tooltip content="搜索">
          <button
            className={`${ICON_BTN} hidden @max-[299px]/mid:grid absolute right-0 top-1/2 -translate-y-1/2`}
            onClick={() => onSearch(query)}
          >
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
      <Tooltip content="迷你播放器">
        <button className={ICON_BTN} onClick={onMini}>
          <Icon name="i-pip" />
        </button>
      </Tooltip>

      <div className={WIN_BTN}>
        <Tooltip content="最小化">
          <button onClick={() => void window.songloft.window.minimize()}>
            <Icon name="i-min" />
          </button>
        </Tooltip>
        <Tooltip content={maximized ? '还原' : '最大化'}>
          <button onClick={() => void window.songloft.window.toggleMaximize()}>
            <Icon name={maximized ? 'i-restore' : 'i-max'} />
          </button>
        </Tooltip>
        <Tooltip content="关闭">
          <button className="close" onClick={() => void window.songloft.window.close()}>
            <Icon name="i-close" />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}
