import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * 类名合并：**组件层的唯一导出**，页面里请直接写字面量类名。
 *
 * 它解决的是「默认类 + 调用方覆盖」这一件事：`cn('px-3', props.className)` 里调用方写
 * `px-5` 时，最终只留 `px-5`。没有它的时候，两个同族类并存靠的是「CSS 后写者胜」——
 * 与书写顺序有关、与文件扫描顺序有关，重构时极容易翻车。
 *
 * ★ 自定义令牌必须在这里注册。
 *   tailwind-merge 的分类表是**内置的那套**：`text-label` 会被当成 `text-<color>`
 *   （颜色组），于是 `cn('text-label text-ink-2')` 会把字号删掉 —— 症状是「文字颜色
 *   在、字号莫名变回默认」，极难查。下面把 theme.css 里新增的字号 / 圆角 / 阴影令牌
 *   逐个登记，它们才会被归到正确的组里（字号归字号、颜色归颜色，互不删）。
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      /* @theme 的 --text-*（见 styles/theme.css 的「字号」段） */
      'font-size': [
        {
          text: ['micro', 'label', 'ui', 'body', 'title', 'head', 'display', 'hero']
        }
      ],
      /* @theme 的 --radius-* */
      rounded: [{ rounded: ['ctl', 'card', 'menu', 'pill'] }],
      /* @theme 的 --shadow-* */
      shadow: [{ shadow: ['card', 'raise', 'pop'] }]
    }
  }
})

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
