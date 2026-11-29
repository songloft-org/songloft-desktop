type IconProps = {
  name: string
  className?: string
}

/**
 * 图标统一走 index.html 里的 SVG symbol 精灵。
 *
 * 只用 currentColor 描边：换肤与明暗都靠 CSS 变量，图标不必各写一份颜色。
 * 默认 16px，需要别的尺寸时由调用方在 className 里覆盖（`[&_.icon]:h-3` 一类）。
 */
export function Icon({ name, className = '' }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={`icon fill-none flex-none h-4 stroke-current [stroke-linecap:round] [stroke-linejoin:round] stroke-[1.75] w-4 ${className}`}
    >
      <use href={`#${name}`} />
    </svg>
  )
}

/** 无封面时的品牌占位图（index.html 的 coverArt symbol） */
export function CoverArt({ className = '' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className}>
      <use href="#coverArt" />
    </svg>
  )
}

/**
 * 电台缺省封面：品牌渐变（gradOf 台名）+ 白色电台图标。
 *
 * 与电台列表的 rad-logo 是同一套口径（同一个 gradOf 键、同一颗 #i-radio）——
 * 控制栏 / 迷你播放器在电台播放态用它，别处再写一份迟早跟列表漂移。
 * 尺寸由调用方的容器定（通常 absolute inset-0 铺满），图标按容器 40% 缩放，
 * 颜色照抄列表的 rgba(255,255,255,.92)。
 */
export function RadioCover({
  grad = 'g1',
  className = ''
}: {
  grad?: 'g1' | 'g2' | 'g3' | 'g4'
  className?: string
}) {
  return (
    <span
      className={`${grad} ${className} grid place-items-center overflow-hidden [&_.icon]:h-[40%] [&_.icon]:relative [&_.icon]:w-[40%] text-[rgba(255,255,255,.92)]`}
    >
      <Icon name="i-radio" />
    </span>
  )
}
