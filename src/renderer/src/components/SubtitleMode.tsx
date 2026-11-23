import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/**
 * 形态五：字幕功能（原稿 #s-subtitle 的 .subtitle-stage，逐字迁移）
 * 原稿 script 行为：
 *  - 当前唱词行始终居中（lyric-track translateY）
 *  - 四边热区拖拽改尺寸（左/上边同时改位置，对侧边缘固定；宽 ≥260、高 ≥ minHeight）
 *  - 字号滑块 → --lyric-fs（行高随之变化）→ 重新居中 + 高度不足一行时抬到最低高度
 *  - 背景透明度滑块 → --bg-alpha
 *  - 上一句 / 当前句 / 下一句颜色 → --lyric-prev / --lyric-cur / --lyric-next，各自「重置」恢复初始色
 *  - 高亮字色板为静态选中态（原稿无 script）
 * 悬浮条顶栏的置顶 / 设置 / 关闭按钮在原稿中未接 script，保持静态。
 * 明暗跟随：悬浮条底色/顶栏 chrome 走 theme.css 的 --lyr-* token；歌词默认色
 * 随明暗切换——用户自定义过的颜色保留，未动过的恢复到当前模式的默认。
 */

type LyricKey = 'prev' | 'cur' | 'next'

/** 各明暗态的歌词默认色：暗态即原稿值；明态白底条上白字不可见，换深字 */
const LYRIC_DEFAULTS: Record<'light' | 'dark', Record<LyricKey, string>> = {
  light: { prev: '#77747F', cur: '#2C2B33', next: '#77747F' },
  dark: { prev: '#8A8796', cur: '#FFFFFF', next: '#8A8796' }
}

export function SubtitleMode({ mode }: { mode: 'light' | 'dark' }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const vpRef = useRef<HTMLDivElement>(null)

  const [fs, setFs] = useState(12)
  const [alpha, setAlpha] = useState(100)
  const [prevColor, setPrevColor] = useState(LYRIC_DEFAULTS.dark.prev)
  const [curColor, setCurColor] = useState(LYRIC_DEFAULTS.dark.cur)
  const [nextColor, setNextColor] = useState(LYRIC_DEFAULTS.dark.next)
  // 用户动过色板的键：明暗切换时只重置没动过的，自定义不丢
  const touched = useRef<Set<LyricKey>>(new Set())

  // 明暗切换：未自定义的颜色恢复到当前模式默认（自定义过的保持原样）
  useEffect(() => {
    const defs = LYRIC_DEFAULTS[mode]
    if (!touched.current.has('prev')) setPrevColor(defs.prev)
    if (!touched.current.has('cur')) setCurColor(defs.cur)
    if (!touched.current.has('next')) setNextColor(defs.next)
  }, [mode])

  const pick = (key: LyricKey, color: string) => {
    touched.current.add(key)
    if (key === 'prev') setPrevColor(color)
    else if (key === 'cur') setCurColor(color)
    else setNextColor(color)
  }
  /** 「重置」= 回到当前模式的默认色，并清掉自定义标记 */
  const resetColor = (key: LyricKey) => {
    touched.current.delete(key)
    const c = LYRIC_DEFAULTS[mode][key]
    if (key === 'prev') setPrevColor(c)
    else if (key === 'cur') setCurColor(c)
    else setNextColor(c)
  }

  // 把当前行中心对齐到视口垂直中点；行数由视口高度自动容纳，不依赖配置
  const centerCurrent = useCallback(() => {
    const track = trackRef.current
    if (!track) return
    const cur = track.querySelector<HTMLElement>('.l.cur')
    if (!cur) return
    const centerInTrack = cur.offsetTop + cur.offsetHeight / 2
    track.style.transform = 'translateY(' + -centerInTrack + 'px)'
  }, [])

  // 初次定位 + 窗口尺寸变化时重新居中
  useEffect(() => {
    centerCurrent()
    window.addEventListener('resize', centerCurrent)
    return () => window.removeEventListener('resize', centerCurrent)
  }, [centerCurrent])

  // 字幕区在所属 section 上是 display:none，初次 mount 时 offset 测不到（同原稿 recalcLyricCenter 口径）：
  // 视口从不可见变为可见、或被拖拽改尺寸时高度会变，ResizeObserver 触发重算
  useEffect(() => {
    const vp = vpRef.current
    if (!vp || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => centerCurrent())
    ro.observe(vp)
    return () => ro.disconnect()
  }, [centerCurrent])

  // 字号变化 → 行高(--lh)随之变化 → 高度不足一行时抬到最低高度 → 重新居中
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const minH = parseFloat(getComputedStyle(box).minHeight) || 60
    if (box.offsetHeight < minH) box.style.height = minH + 'px'
    centerCurrent()
  }, [fs, centerCurrent])

  // 四边热区拖动改尺寸：左/上边同时改位置，使对侧边缘固定
  const startResize = (e: React.MouseEvent, dir: string) => {
    e.preventDefault()
    e.stopPropagation()
    const box = boxRef.current
    if (!box) return
    const startX = e.clientX
    const startY = e.clientY
    const w0 = box.offsetWidth
    const h0 = box.offsetHeight
    // position:relative 下 left/top 是相对静态位置的偏移，读取当前值作基准
    const offL0 = parseInt(box.style.left, 10) || 0
    const offT0 = parseInt(box.style.top, 10) || 0
    const minH = parseFloat(getComputedStyle(box).minHeight) || 60
    const move = (ev: MouseEvent) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      let l = offL0
      let t = offT0
      let w = w0
      let h = h0
      if (dir === 'r') {
        w = Math.max(260, w0 + dx)
      } else if (dir === 'l') {
        w = Math.max(260, w0 - dx)
        l = offL0 + (w0 - w)
      } else if (dir === 'b') {
        h = Math.max(minH, h0 + dy)
      } else if (dir === 't') {
        h = Math.max(minH, h0 - dy)
        t = offT0 + (h0 - h)
      }
      box.style.width = w + 'px'
      box.style.height = h + 'px'
      box.style.left = l + 'px'
      box.style.top = t + 'px'
      centerCurrent()
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  const boxStyle = {
    '--lyric-fs': fs + 'px',
    '--bg-alpha': alpha / 100,
    '--lyric-prev': prevColor,
    '--lyric-cur': curColor,
    '--lyric-next': nextColor
  } as React.CSSProperties

  return (
    <div className="subtitle-stage items-start flex flex-wrap gap-9 px-0.5 py-1.5">
      <div>
        <div className="mini-cap text-ink-2 text-[11px] mb-[7px]">
          悬浮歌词条 — 置于所有窗口之上
        </div>
        <div
          ref={boxRef}
          className="float-lyrics [&:hover_.float-tools]:opacity-100 bg-transparent text-white [--bg-alpha:1] [--lh:calc(var(--lyric-fs)*2)] [--lyric-fs:12px] flex flex-col min-h-[calc(36px_+_var(--lh))] min-w-[260px] overflow-hidden relative rounded-none shadow-[var(--lyr-shadow)] w-[420px]"
          style={boxStyle}
        >
          <div className="float-tools [&_.grip]:grid [&_.grip]:mr-1.5 [&_.grip]:place-items-center [&_.grip]:text-[#6E6B78] [&_.grip_.icon]:h-[13px] [&_.grip_.icon]:w-[13px] [&_.icon]:h-3.5 [&_.icon]:w-3.5 [&_.spacer]:flex-1 [&_button.pin-on]:text-accent [&_button:hover]:bg-[var(--lyr-btn-hover-bg)] [&_button:hover]:text-[var(--lyr-btn-hover-ink)] [&_button]:grid [&_button]:h-5.5 [&_button]:place-items-center [&_button]:rounded-[5px] [&_button]:text-[var(--lyr-btn)] [&_button]:w-5.5 items-center bg-[rgba(var(--lyr-bg-rgb),var(--bg-alpha))] border-[rgba(var(--lyr-brd-rgb),.08)] border-b box-border-box flex duration-[180ms] flex-none gap-1 h-9 opacity-0 px-2.5 py-[7px] transition-[opacity]">
            <span className="grip">
              <Icon name="i-grip" />
            </span>
            <Tooltip content="置顶">
              <button className="pin-on">
                <Icon name="i-pin" />
              </button>
            </Tooltip>
            <Tooltip content="设置">
              <button>
                <Icon name="i-gear" />
              </button>
            </Tooltip>
            <div className="spacer flex-1"></div>
            <Tooltip content="关闭">
              <button>
                <Icon name="i-close" />
              </button>
            </Tooltip>
          </div>
          <div
            ref={vpRef}
            className="lyric-viewport bg-[rgba(var(--lyr-bg-rgb),var(--bg-alpha))] flex-1 min-h-[var(--lh)] overflow-hidden relative"
          >
            <div
              ref={trackRef}
              className="lyric-track [&_.l.cur]:text-[var(--lyric-cur,#fff)] [&_.l.cur]:text-[calc(var(--lyric-fs)_+_4px)] [&_.l.cur]:font-semibold [&_.l.cur_em]:text-accent [&_.l.cur_em]:not-italic [&_.l.prev]:text-[var(--lyric-prev,#8A8796)] [&_.l]:text-[var(--lyric-next,#8A8796)] [&_.l]:text-[var(--lyric-fs)] [&_.l]:h-[var(--lh)] [&_.l]:leading-[var(--lh)] [&_.l]:overflow-hidden [&_.l]:px-5 [&_.l]:py-0 [&_.l]:text-ellipsis [&_.l]:whitespace-nowrap left-0 absolute right-0 text-center top-[50%] will-change-transform"
            >
              <div className="l prev">行车窗外灯火流淌</div>
              <div className="l prev">划过 quiet 的旧时光</div>
              <div className="l prev">夜色漫过了街角</div>
              <div className="l cur">
                照亮<em>孤独</em>的星光
              </div>
              <div className="l next">我们在银河里远航</div>
              <div className="l next">风掠过沉默的山岗</div>
              <div className="l next">把心事轻轻收藏</div>
            </div>
          </div>
          <div
            className="rz rz-t absolute z-5 cursor-ns-resize h-1.5 left-0 right-0 top-0"
            data-rz="t"
            onMouseDown={(e) => startResize(e, 't')}
          ></div>
          <div
            className="rz rz-b absolute z-5 bottom-0 cursor-s-resize h-1.5 left-0 right-0"
            data-rz="b"
            onMouseDown={(e) => startResize(e, 'b')}
          ></div>
          <div
            className="rz rz-l absolute z-5 bottom-0 cursor-ew-resize left-0 top-0 w-1.5"
            data-rz="l"
            onMouseDown={(e) => startResize(e, 'l')}
          ></div>
          <div
            className="rz rz-r absolute z-5 bottom-0 cursor-e-resize right-0 top-0 w-1.5"
            data-rz="r"
            onMouseDown={(e) => startResize(e, 'r')}
          ></div>
        </div>
      </div>
      <div>
        <div className="mini-cap text-ink-2 text-[11px] mb-[7px]">字幕设置面板</div>
        <div className="sub-settings [&_.switch-row]:items-center [&_.switch-row]:border-line [&_.switch-row]:border-t [&_.switch-row]:flex [&_.switch-row]:justify-between [&_.switch-row]:pt-3 [&_h4]:text-ink [&_h4]:text-[12px] [&_h4]:mb-3.5 bg-surface border-line border-solid border p-4 rounded-xl shadow-[var(--shadow)] w-[280px]">
          <h4>字幕设置</h4>
          <div className="set-row [&_span]:text-ink-2 [&_span]:text-[11px] items-center flex justify-between mb-3.5">
            <span>字号</span>
            <div className="fs-slider [&_input[type=range]]:accent-accent [&_input[type=range]]:cursor-pointer [&_input[type=range]]:h-[3px] [&_input[type=range]]:w-[110px] items-center flex flex-1 gap-2 justify-end max-w-[150px]">
              <input
                type="range"
                min={10}
                max={48}
                value={fs}
                id="lyric-fs"
                onChange={(e) => setFs(Number(e.target.value))}
              />
              <span
                className="fs-val text-accent text-[10px] font-semibold text-right w-6.5"
                id="lyric-fs-val"
              >
                {fs}
              </span>
            </div>
          </div>
          <div className="set-row [&_span]:text-ink-2 [&_span]:text-[11px] items-center flex justify-between mb-3.5">
            <span>背景透明度</span>
            <div className="fs-slider [&_input[type=range]]:accent-accent [&_input[type=range]]:cursor-pointer [&_input[type=range]]:h-[3px] [&_input[type=range]]:w-[110px] items-center flex flex-1 gap-2 justify-end max-w-[150px]">
              <input
                type="range"
                min={0}
                max={100}
                value={alpha}
                id="sub-alpha"
                onChange={(e) => setAlpha(Number(e.target.value))}
              />
              <span
                className="fs-val text-accent text-[10px] font-semibold text-right w-6.5"
                id="sub-alpha-val"
              >
                {alpha}
              </span>
            </div>
          </div>
          <div className="set-row [&_span]:text-ink-2 [&_span]:text-[11px] items-center flex justify-between mb-3.5">
            <span>上一句颜色</span>
            <div className="color-group items-center flex gap-2">
              <input
                type="color"
                className="color-pick [&::-webkit-color-swatch-wrapper]:p-0.5 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-[3px] bg-none border-line border-solid border cursor-pointer h-5.5 overflow-hidden p-0 rounded-[5px] w-5.5"
                id="lyric-prev"
                value={prevColor}
                onChange={(e) => pick('prev', e.target.value)}
              />
              <button
                className="color-reset bg-surface-2 border-line border-solid border text-ink-3 cursor-pointer text-[10px] hover:border-accent hover:text-accent leading-[1] px-[7px] py-1 rounded-[5px]"
                data-reset="lyric-prev"
                onClick={() => resetColor('prev')}
              >
                重置
              </button>
            </div>
          </div>
          <div className="set-row [&_span]:text-ink-2 [&_span]:text-[11px] items-center flex justify-between mb-3.5">
            <span>当前句颜色</span>
            <div className="color-group items-center flex gap-2">
              <input
                type="color"
                className="color-pick [&::-webkit-color-swatch-wrapper]:p-0.5 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-[3px] bg-none border-line border-solid border cursor-pointer h-5.5 overflow-hidden p-0 rounded-[5px] w-5.5"
                id="lyric-cur"
                value={curColor}
                onChange={(e) => pick('cur', e.target.value)}
              />
              <button
                className="color-reset bg-surface-2 border-line border-solid border text-ink-3 cursor-pointer text-[10px] hover:border-accent hover:text-accent leading-[1] px-[7px] py-1 rounded-[5px]"
                data-reset="lyric-cur"
                onClick={() => resetColor('cur')}
              >
                重置
              </button>
            </div>
          </div>
          <div className="set-row [&_span]:text-ink-2 [&_span]:text-[11px] items-center flex justify-between mb-3.5">
            <span>下一句颜色</span>
            <div className="color-group items-center flex gap-2">
              <input
                type="color"
                className="color-pick [&::-webkit-color-swatch-wrapper]:p-0.5 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-[3px] bg-none border-line border-solid border cursor-pointer h-5.5 overflow-hidden p-0 rounded-[5px] w-5.5"
                id="lyric-next"
                value={nextColor}
                onChange={(e) => pick('next', e.target.value)}
              />
              <button
                className="color-reset bg-surface-2 border-line border-solid border text-ink-3 cursor-pointer text-[10px] hover:border-accent hover:text-accent leading-[1] px-[7px] py-1 rounded-[5px]"
                data-reset="lyric-next"
                onClick={() => resetColor('next')}
              >
                重置
              </button>
            </div>
          </div>
          <div className="set-row [&_span]:text-ink-2 [&_span]:text-[11px] items-center flex justify-between mb-3.5">
            <span>高亮字颜色</span>
            <div className="swatches flex gap-[7px]">
              <span
                className="swatch-c active [&.active]:border-ink [&.active]:shadow-[0_0_0_2px_var(--color-surface)_inset] border-transparent border-solid border-0.5 cursor-pointer h-4.5 rounded-full w-4.5"
                style={{ background: '#AFA9EC' }}
              ></span>
              <span
                className="swatch-c [&.active]:border-ink [&.active]:shadow-[0_0_0_2px_var(--color-surface)_inset] border-transparent border-solid border-0.5 cursor-pointer h-4.5 rounded-full w-4.5"
                style={{ background: '#F6D365' }}
              ></span>
              <span
                className="swatch-c [&.active]:border-ink [&.active]:shadow-[0_0_0_2px_var(--color-surface)_inset] border-transparent border-solid border-0.5 cursor-pointer h-4.5 rounded-full w-4.5"
                style={{ background: '#3F9E80' }}
              ></span>
              <span
                className="swatch-c [&.active]:border-ink [&.active]:shadow-[0_0_0_2px_var(--color-surface)_inset] border-transparent border-solid border-0.5 cursor-pointer h-4.5 rounded-full w-4.5"
                style={{ background: '#E08A3C' }}
              ></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
