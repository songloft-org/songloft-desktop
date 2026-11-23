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
