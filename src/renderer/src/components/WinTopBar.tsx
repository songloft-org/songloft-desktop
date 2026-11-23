import type { CSSProperties } from 'react'

import { Icon } from './ui/Icon'
import { flashTip } from './ui/Tooltip'
import { Tooltip } from './ui/Tooltip'

/** 内联兜底：不依赖样式表是否已更新（dev 缓存/热更失效时 CSS 可能落后于 JSX） */
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as CSSProperties
const DRAG = { WebkitAppRegion: 'drag' } as CSSProperties

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-[150ms] h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

/**
 * 音乐模式的顶栏。
 *
 * ★ 布局是**三段 + space-between**：左（品牌/标题/形态切换）、中（搜索框）、右（图标/窗口钮）。
 *   搜索那一块**不能**用 `flex-1` 铺满剩余宽度：铺满之后，中间那大片「看起来是空白」的地方
 *   命中的是它的容器而不是标题栏，窗口就拖不动了（`-webkit-app-region` 只按元素矩形算）。
 *   中间段只占自己内容宽，两侧空白直接属于 `.win-topbar` 的 drag 区域。
 */
/**
 * 【临时诊断】把顶栏上每次 pointerdown 的命中对象直接显示出来。
 * 若点击后**没有任何提示**，说明按下事件根本没进渲染层（被拖拽区在浏览器进程里消费）。
 */
function reportHit(event: React.PointerEvent): void {
  const target = event.target as HTMLElement
  const cls = (target.getAttribute('class') || '').split(' ')[0] || '-'
  const region =
    (getComputedStyle(target) as unknown as { webkitAppRegion?: string }).webkitAppRegion ?? '-'
  flashTip(`命中 ${target.tagName}.${cls} · ${region}`, 2500)
}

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
    <div
      className="win-topbar titlebar items-center bg-surface border-line border-b flex gap-3.5 h-11 relative px-3.5 py-0"
      onPointerDownCapture={reportHit}
    >
      <div className="items-center flex flex-none gap-3.5">
        <div className="brand-mark bg-[image:var(--logo-url)] bg-center bg-no-repeat bg-contain flex-none h-5 w-5"></div>
        <div className="win-logo items-center flex text-[12px] font-semibold gap-2 whitespace-nowrap">
          SONGLOFT
        </div>
        <div className="segment [&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-[11px] [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-[5px] [&_button]:whitespace-nowrap items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-[7px]">
          <button className="active">音乐</button>
          <button onClick={onGotoExtended}>扩展 →</button>
        </div>
      </div>

      {/* 空白带用**空叶子 div** 承担：拖拽判定只认命中元素自身的矩形，
          容器（哪怕写了 drag）在部分平台上不算数；空 div 没有子元素，命中它就能拖。 */}
      <div aria-hidden className="titlebar-gap flex-1 self-stretch" style={DRAG} />

      <div className="topbar-mid relative flex flex-none items-center justify-center">
        <div className="search [&_.icon]:h-[13px] [&_.icon]:w-[13px] items-center bg-surface-2 text-ink-3 flex gap-[7px] h-6.5 px-2.5 rounded-md w-[320px] max-w-full min-w-[150px]">
          <Icon name="i-search" />
          <span className="min-w-0 truncate">搜索歌曲、歌手、歌单</span>
        </div>
        <Tooltip content="搜索">
          <button className="icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 duration-[150ms] h-6.5 hidden hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5 absolute right-0 top-1/2 -translate-y-1/2">
            <Icon name="i-search" />
          </button>
        </Tooltip>
      </div>

      <div aria-hidden className="titlebar-gap flex-1 self-stretch" style={DRAG} />

      <div className="items-center flex flex-none gap-3.5">
        <Tooltip content="换肤">
          <button className={ICON_BTN} style={NO_DRAG} onClick={onTheme}>
            <Icon name="i-palette" />
          </button>
        </Tooltip>
        <Tooltip content="设置">
          <button className={ICON_BTN} style={NO_DRAG} onClick={onSettings}>
            <Icon name="i-gear" />
          </button>
        </Tooltip>
        <Tooltip content="切换到迷你播放器">
          <button className={ICON_BTN} style={NO_DRAG} onClick={onGotoMini}>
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
    </div>
  )
}
