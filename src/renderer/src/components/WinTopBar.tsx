import { useEffect, useRef, useState } from 'react'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-[150ms] h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

/**
 * 音乐模式的顶栏。
 *
 * ★ 布局是**三段 + space-between**：左（品牌/标题/形态切换）、中（搜索框）、右（图标/窗口钮）。
 *   搜索那一块**不能**用 `flex-1` 铺满剩余宽度：铺满之后，中间那大片「看起来是空白」的地方
 *   命中的是它的容器而不是标题栏，窗口就拖不动了（`-webkit-app-region` 只按元素矩形算）。
 *   中间段只占自己内容宽，两侧空白直接属于 `.win-topbar` 的 drag 区域。
 *
 * ★ 宽度收缩顺序：窗口变窄时**先压缩搜索框**（320px → 最少 200px，往中间收），
 *   搜索框可用宽度不足 200px 时整个换成一颗搜索图标按钮，落在「换肤」左边 ——
 *   右侧的窗口控制钮（尤其关闭）任何宽度下都不能被挤出去。
 *   测量靠 ResizeObserver 盯标题栏宽度 + 两侧定宽段实测宽度，阈值判断在 JS 里做。
 */
const SEARCH_MAX = 320
const SEARCH_MIN = 200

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
  const barRef = useRef<HTMLDivElement | null>(null)
  const leftRef = useRef<HTMLDivElement | null>(null)
  const rightRef = useRef<HTMLDivElement | null>(null)
  /** 搜索框当前可用宽度；null = 收成图标按钮 */
  const [searchWidth, setSearchWidth] = useState<number | null>(SEARCH_MAX)

  useEffect(() => {
    const bar = barRef.current
    const left = leftRef.current
    const right = rightRef.current
    if (!bar || !left || !right) return
    const measure = () => {
      setSearchWidth((prev) => {
        // 收成图标后中段没了，容器子元素少两个，间隙也从 4 个变 3 个（gap-3.5 = 14px）；
        // 常态按 4 个间隙扣。两种形态的阈值差 14px 天然形成滞回，不会在边界上抖动。
        // clientWidth 含内边距，px-3.5 左右各 14px 要扣掉。
        const collapsed = prev === null
        const room =
          bar.getBoundingClientRect().width -
          28 -
          left.getBoundingClientRect().width -
          right.getBoundingClientRect().width -
          14 * (collapsed ? 3 : 4)
        // 用 rect 的小数宽度测量、分配时 floor：offsetWidth/clientWidth 会取整，
        // 亚像素误差会把贴着右缘的关闭钮切出一条边。
        return room < SEARCH_MIN ? null : Math.floor(Math.min(SEARCH_MAX, room))
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    // 左右两组的宽度也要盯：内容静态但 webfont 加载前后会变宽，只盯 bar 会漏掉
    ro.observe(bar)
    ro.observe(left)
    ro.observe(right)
    return () => ro.disconnect()
  }, [])

  return (
    <div
      ref={barRef}
      className="win-topbar titlebar items-center bg-surface border-line border-b flex gap-3.5 h-11 relative px-3.5 py-0"
    >
      <div ref={leftRef} className="items-center flex flex-none gap-3.5">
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
      <div aria-hidden className="titlebar-gap flex-1 self-stretch" />

      {searchWidth !== null && (
        <>
          <div aria-hidden className="titlebar-gap flex-1 self-stretch" />
          <div className="topbar-mid relative flex flex-none items-center justify-center">
            <div
              style={{ width: searchWidth }}
              className="search [&_.icon]:h-[13px] [&_.icon]:w-[13px] items-center bg-surface-2 text-ink-3 flex gap-[7px] h-6.5 px-2.5 rounded-md"
            >
              <Icon name="i-search" />
              <span className="min-w-0 truncate">搜索歌曲、歌手、歌单</span>
            </div>
          </div>
        </>
      )}

      <div aria-hidden className="titlebar-gap flex-1 self-stretch" />

      <div ref={rightRef} className="items-center flex flex-none gap-3.5">
        {searchWidth === null && (
          <Tooltip content="搜索">
            <button className={ICON_BTN}>
              <Icon name="i-search" />
            </button>
          </Tooltip>
        )}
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
    </div>
  )
}
