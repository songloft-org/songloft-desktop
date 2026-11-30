import type { LyricLine, LyricWordProgress } from '@shared/lyric'

/**
 * 一行歌词的渲染（含逐字填充、翻译 / 罗马音）。
 *
 * ★ 满窗播放与迷你窗歌词面板**共用这一个**：逐字渐变的断点、已唱/未唱的字色、译/音的
 *   字号比例都只该有一份 —— 抄一份出去，两边迟早一边会亮错字。
 * ★ 尺寸走 `variant` 而不是让调用方塞类名：满窗播放那套是视口单位 + 容器查询（`@max-[820px]`
 *   那一族变体），迷你面板是固定小字号，混着传只会两边都读不懂。
 */

const LYRIC_TONE = {
  active: { text: 'text-ink', sub: 'opacity-90' },
  near: { text: 'text-ink-2', sub: 'opacity-70' },
  far: { text: 'text-ink-2 opacity-65', sub: 'opacity-70' }
} as const

/**
 * 取第 i 行的明暗档。
 *
 * 没有当前行时（纯文本歌词、activeIdx 为 -1）整片都是正文，统一按相邻档全亮，
 * 不去按距离分远近。
 */
export const lyricToneOf = (i: number, active: number) =>
  active < 0
    ? LYRIC_TONE.near
    : i === active
      ? LYRIC_TONE.active
      : Math.abs(i - active) === 1
        ? LYRIC_TONE.near
        : LYRIC_TONE.far

export function LyricRow({
  line,
  index,
  activeIndex,
  activeWord,
  showTranslation,
  showRoman,
  variant = 'big'
}: {
  line: LyricLine
  /** 行下标；同时落成 `data-lyr` —— 自动居中靠它反查 DOM */
  index: number
  activeIndex: number
  /** 当前行的逐字进度（见 @shared/lyric 的 findWordProgress）；非当前行为 null */
  activeWord: LyricWordProgress | null
  showTranslation: boolean
  showRoman: boolean
  variant?: 'big' | 'mini'
}) {
  const isActive = index === activeIndex
  const worded = isActive && line.words.length > 0 && activeWord !== null
  const tone = lyricToneOf(index, activeIndex)
  /*
   * 只过渡颜色/透明度：字号若带过渡，居中测量会在动画后失效，高亮行就会从正中慢慢漂走。
   * ★ 迷你面板用字号令牌（text-title / text-body），不写任意像素值 —— 类名护栏里那条规定
   *   就是为了不让「12px 还是 13px」散落在组件里。
   */
  const leading = variant === 'big' ? 'leading-[1.5]' : 'leading-[1.45]'
  const size =
    variant === 'big'
      ? isActive
        ? `${worded ? tone.text : 'text-accent'} text-[clamp(19px,2.45vw,32px)] font-semibold @max-[820px]/big:text-[clamp(15px,2.45vw,24px)]`
        : `${tone.text} text-[clamp(14px,1.78vw,22px)] @max-[820px]/big:text-[clamp(12px,1.78vw,17.5px)]`
      : isActive
        ? `${worded ? tone.text : 'text-accent'} text-title font-semibold`
        : `${tone.text} text-body`

  return (
    <div
      data-lyr={index}
      className={`bl relative ${leading} transition-[color,opacity] duration-[200ms] ${size}`}
    >
      {worded && activeWord ? (
        <span aria-label={line.text}>
          {line.words.map((word, wi) => {
            if (wi < activeWord.index)
              return (
                <span key={wi} className="text-accent">
                  {word.text}
                </span>
              )
            // 当前行未唱部分与已唱部分拉开：已唱 accent，未唱 ink（同主文字档）
            if (wi > activeWord.index)
              return (
                <span key={wi} className="text-ink">
                  {word.text}
                </span>
              )
            // 当前字：渐变在字内部按播放进度推进，颜色只走 token
            const pct = Math.round(activeWord.ratio * 100)
            return (
              <span
                key={wi}
                className="text-ink"
                style={{
                  backgroundImage: `linear-gradient(90deg, var(--color-accent) ${pct}%, var(--color-ink) ${pct}%)`,
                  WebkitBackgroundClip: 'text',
                  backgroundClip: 'text',
                  color: 'transparent'
                }}
              >
                {word.text}
              </span>
            )
          })}
        </span>
      ) : (
        line.text
      )}
      {showTranslation && line.translation ? (
        <div className={`text-ink-2 text-[0.62em] ${tone.sub}`}>{line.translation}</div>
      ) : null}
      {showRoman && line.roman ? (
        <div className={`text-ink-2 text-[0.56em] ${tone.sub}`}>{line.roman}</div>
      ) : null}
    </div>
  )
}
