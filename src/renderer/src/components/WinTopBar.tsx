import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-[150ms] h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

/* 搜索收成的那颗图标钮：display 走容器查询（中段 < 200px 才出现）。
   不能直接复用 ICON_BTN —— 它里面写死的 grid 会和这里的 hidden 打架。 */
const SEARCH_ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 hidden duration-[150ms] h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5 @max-[200px]:grid'

/**
 * 音乐模式的顶栏。
 *
 * ★ 布局是**三段 + space-between**：左（品牌/标题/形态切换）、中（搜索框）、右（图标/窗口钮）。
 *   中间段**不能**用 `flex-1` 铺满剩余宽度：铺满之后，中间那大片「看起来是空白」的地方
 *   命中的是它的容器而不是标题栏，窗口就拖不动了（`-webkit-app-region` 只按元素矩形算）。
 *   两侧空白仍由两个空叶子 div（flex-1）承担拖拽区。
 *
 * ★ 收缩全程纯 CSS（flexbox 收缩 + 容器查询），没有一行 JS 测量：
 *   - 中段 `basis-[320px] min-w-0 max-w-[320px]` 且允许 shrink：窗口变窄时两侧空白带
 *     先缩到 0，随后中段从 320px 起被压缩，搜索框 `w-full` 跟着收、文字 truncate；
 *   - 中段同时是 `@container` 容器：宽度 < 200px 时搜索框 `@max-[200px]:hidden` 收起，
 *     同一容器查询让图标钮 `@max-[200px]:grid` 出现 —— 两者永不共存；
 *   - 中段 `justify-end`：图标钮贴中段右端，而收起时右侧空白带必已缩到 0 宽，
 *     于是图标落在「换肤」左边，与右组之间隔着的正是标题栏的 gap-3.5（14px），
 *     间距与右组内部一致。右侧窗口钮（尤其关闭）任何宽度下都不会被挤出去。
 *   容器查询在布局期同步求值，没有 JS 方案的取整误差、字体加载时机与滞回问题。
 */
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
      <div aria-hidden className="titlebar-gap flex-1 self-stretch" />

      <div className="topbar-mid @container relative flex min-w-0 basis-[320px] max-w-[320px] items-center justify-end">
        <div className="search @max-[200px]:hidden [&_.icon]:h-[13px] [&_.icon]:w-[13px] items-center bg-surface-2 text-ink-3 flex gap-[7px] h-6.5 w-full px-2.5 rounded-md">
          <Icon name="i-search" />
          <span className="min-w-0 truncate">搜索歌曲、歌手、歌单</span>
        </div>
        <Tooltip content="搜索">
          <button className={SEARCH_ICON_BTN}>
            <Icon name="i-search" />
          </button>
        </Tooltip>
      </div>

      <div aria-hidden className="titlebar-gap flex-1 self-stretch" />

      <div className="items-center flex flex-none gap-3.5">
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
