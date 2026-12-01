/**
 * 横向卡片带的分页换算（歌手页「专辑」横带的分页点用它）。
 *
 * ★ 纯函数、不碰 DOM：宽度与滚动位置由调用方量好再传进来，测试能覆盖
 *   「隐藏的页面槽 clientWidth = 0」「亚像素舍入多出一页」「最后一页短一截滚不满」
 *   这些只在真机上偶发的边界。
 * ★ 页 = **一屏**（viewport = 容器 clientWidth），不是一张卡：分页点给出的入口是
 *   「翻一屏」，与拖拽的自由滑动互不冲突。
 */

/** 一屏切分后的页数；宽度未知 / 不可滚一律按 1 页 */
export function pageCount(scrollWidth: number, viewport: number): number {
  if (!Number.isFinite(scrollWidth) || !Number.isFinite(viewport)) return 1
  if (viewport <= 0 || scrollWidth <= viewport) return 1
  // 减 1px 抵掉亚像素/取整造成的「明明刚好一屏却多出一页」；真要溢出时它自然会进位
  return Math.max(1, Math.ceil((scrollWidth - 1) / viewport))
}

/** 第 page 页对应的 scrollLeft；越界页码夹到首尾，最后一页不越过最大可滚距离 */
export function pageOffset(page: number, viewport: number, scrollWidth: number): number {
  if (!Number.isFinite(page) || !Number.isFinite(viewport) || !Number.isFinite(scrollWidth))
    return 0
  if (viewport <= 0) return 0
  const max = Math.max(0, scrollWidth - viewport)
  const last = pageCount(scrollWidth, viewport) - 1
  const target = Math.min(Math.max(0, Math.trunc(page)), Math.max(0, last))
  return Math.min(target * viewport, max)
}

/**
 * 当前 scrollLeft 最接近哪一页。
 *
 * 取「与各页锚点距离最近」而不是 `round(scrollLeft / viewport)`：最后一页的锚点是
 * `scrollWidth - viewport`，短一截时永远到不了 `(pages-1) * viewport`，直接除会
 * 永远点不亮最后一颗点。
 */
export function pageIndex(
  scrollLeft: number,
  viewport: number,
  pages: number,
  scrollWidth: number
): number {
  if (!Number.isFinite(scrollLeft) || viewport <= 0 || pages <= 1) return 0
  const max = Math.max(0, scrollWidth - viewport)
  const clamped = Math.min(Math.max(0, scrollLeft), max)
  let best = 0
  let bestDistance = Number.POSITIVE_INFINITY
  for (let i = 0; i < pages; i += 1) {
    const distance = Math.abs(pageOffset(i, viewport, scrollWidth) - clamped)
    if (distance < bestDistance) {
      best = i
      bestDistance = distance
    }
  }
  return best
}
