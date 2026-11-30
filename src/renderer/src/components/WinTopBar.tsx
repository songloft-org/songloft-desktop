import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'
import { useSearch } from '@/state/useSearch'

const ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 grid duration-150 h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5'

/* 搜索收成的那颗图标钮：display 走容器查询（中段 < 200px 才出现）。
   不能直接复用 ICON_BTN —— 它里面写死的 grid 会和这里的 hidden 打架。 */
const SEARCH_ICON_BTN =
  'icon-btn [&_.icon]:h-[15px] [&_.icon]:w-[15px] text-ink-2 hidden duration-150 h-6.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-md transition-all w-6.5 @max-[200px]:grid'

const SEARCH_BOX =
  'topbar-search @max-[200px]:hidden [&_.icon]:h-[13px] [&_.icon]:w-[13px] items-center bg-surface-2 text-ink-3 flex gap-[7px] h-6.5 w-full px-2.5 rounded-md'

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
 *     于是图标落在「设置」左边，与右组之间隔着的正是标题栏的 gap-3.5（14px），
 *     间距与右组内部一致。右侧窗口钮（尤其关闭）任何宽度下都不会被挤出去。
 *   容器查询在布局期同步求值，没有 JS 方案的取整误差、字体加载时机与滞回问题。
 *
 * ★ 窄窗点搜索图标时给输入框加 .topbar-search-expanded（见 theme.css）：覆盖容器查询的
 *   hidden 并浮在标题栏右侧，宽窗不触发这条分支。输入/按钮在 .titlebar 下已是 no-drag。
 */
export function WinTopBar({
  authed,
  onSettings,
  onGotoMini,
  onGotoExtended,
  onSearch
}: {
  /** 未连接服务器时是纯本地播放器：模式切换与搜索都收掉（仍可从侧栏「连接服务器」登录） */
  authed: boolean
  onSettings: () => void
  onGotoMini: () => void
  onGotoExtended: () => void
  onSearch: () => void
}) {
  const draft = useSearch((s) => s.draft)
  const setDraft = useSearch((s) => s.setDraft)
  const submit = useSearch((s) => s.submit)
  const clear = useSearch((s) => s.clear)
  const [expanded, setExpanded] = useState(false)
  const [empty, setEmpty] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (expanded) inputRef.current?.focus()
  }, [expanded])

  /*
   * Ctrl+F 的落点：窄窗时输入框是收起的（`.topbar-search-expanded` 才露出来），
   * 所以先展开再聚焦；select() 让直接敲新词就替换掉旧关键词。
   */
  const focusRequest = useSearch((s) => s.focusRequest)
  useEffect(() => {
    if (!focusRequest || !authed) return
    setExpanded(true)
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(id)
  }, [focusRequest, authed])

  const doSubmit = (e?: FormEvent) => {
    e?.preventDefault()
    if (!submit()) {
      setEmpty(true)
      inputRef.current?.focus()
      return
    }
    setEmpty(false)
    setExpanded(false)
    onSearch()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setExpanded(false)
      inputRef.current?.blur()
    }
  }

  return (
    <div className="win-topbar titlebar items-center bg-surface border-line border-b flex gap-3.5 h-11 relative px-3.5 py-0">
      <div className="items-center flex flex-none gap-3.5">
        <div className="brand-mark bg-[image:var(--logo-url)] bg-center bg-no-repeat bg-contain flex-none h-5 w-5"></div>
        <div className="win-logo items-center flex text-body font-semibold gap-2 whitespace-nowrap">
          SONGLOFT
        </div>
        {authed ? (
          <div className="segment [&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-ui [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-ctl [&_button]:whitespace-nowrap items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-ctl">
            <button className="active">音乐</button>
            <button onClick={onGotoExtended}>扩展 →</button>
          </div>
        ) : null}
      </div>

      {/* 空白带用**空叶子 div** 承担：拖拽判定只认命中元素自身的矩形，
          容器（哪怕写了 drag）在部分平台上不算数；空 div 没有子元素，命中它就能拖。 */}
      <div aria-hidden className="titlebar-gap flex-1 self-stretch" />

      {authed ? (
        <div className="topbar-mid @container relative flex min-w-0 basis-[320px] max-w-[320px] items-center justify-end">
          <form
            role="search"
            className={`${SEARCH_BOX}${expanded ? ' topbar-search-expanded' : ''}`}
            onSubmit={doSubmit}
          >
            <Icon name="i-search" />
            <input
              ref={inputRef}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                setEmpty(false)
              }}
              onKeyDown={onKeyDown}
              placeholder="搜索歌曲、歌手、歌单"
              aria-label="搜索歌曲、歌手、歌单"
              aria-invalid={empty}
              className="bg-transparent min-w-0 text-ink text-label outline-none placeholder:text-ink-3 w-full"
            />
            {draft ? (
              <Tooltip content="清空搜索">
                <button
                  type="button"
                  aria-label="清空搜索"
                  className="grid h-4 place-items-center rounded-full text-ink-3 hover:bg-surface hover:text-ink"
                  onClick={() => {
                    clear()
                    setEmpty(false)
                    inputRef.current?.focus()
                  }}
                >
                  <Icon name="i-close" className="h-2.5 w-2.5" />
                </button>
              </Tooltip>
            ) : null}
            {empty ? (
              <span className="topbar-search-hint" role="alert">
                请输入关键词
              </span>
            ) : null}
          </form>
          <Tooltip content="搜索">
            <button
              className={expanded ? 'hidden' : SEARCH_ICON_BTN}
              aria-label="展开搜索框"
              onClick={() => setExpanded(true)}
            >
              <Icon name="i-search" />
            </button>
          </Tooltip>
        </div>
      ) : null}

      <div aria-hidden className="titlebar-gap flex-1 self-stretch" />

      <div className="items-center flex flex-none gap-3.5">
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
        <div className="win-ctrls [&_.icon]:h-[13px] [&_.icon]:w-[13px] [&_button.close:hover]:bg-[#E5534B] [&_button.close:hover]:text-white [&_button:hover]:bg-surface-2 [&_button]:text-ink-2 [&_button]:grid [&_button]:h-6 [&_button]:place-items-center [&_button]:rounded-ctl [&_button]:w-6 items-center flex gap-0.5 ml-0.5">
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
