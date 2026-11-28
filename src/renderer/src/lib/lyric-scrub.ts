/**
 * 歌词定位的纯几何换算（拖动 / 滚轮共用的边界规则）。
 *
 * 只做计算、不碰 DOM：这样「指针落在两行之间该归哪一行」「滚轮的 deltaMode 怎么换算」
 * 可以单测，组件里只剩取矩形和 setScrub。歌词区是沉浸式大屏里唯一需要拖动改播放
 * 位置的列表，算错一行在界面上只表现为「跳偏一句」，肉眼很难定位，所以单独抽出。
 */

export interface LineRectLike {
  top: number
  bottom: number
}

/**
 * 指针纵坐标落在哪一行：命中行内取该行，空隙取中心最近的一行，
 * 越过首尾则钳到 0 / 最后一行。空列表返回 -1。
 */
export function lineIndexAtY(rects: readonly LineRectLike[], y: number): number {
  if (rects.length === 0) return -1
  let best = 0
  let bestDistance = Number.POSITIVE_INFINITY
  for (let i = 0; i < rects.length; i += 1) {
    const rect = rects[i]!
    const distance = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0
    if (distance < bestDistance) {
      bestDistance = distance
      best = i
    }
    if (distance === 0) return i
  }
  return best
}

/** 把 WheelEvent 的 deltaY 统一换算成像素（deltaMode 0 像素 / 1 行 / 2 页） */
export function wheelToPixels(deltaY: number, deltaMode: number, lineHeight: number): number {
  if (!Number.isFinite(deltaY)) return 0
  if (deltaMode === 1) return deltaY * (lineHeight > 0 ? lineHeight : 20)
  if (deltaMode === 2) return deltaY * (lineHeight > 0 ? lineHeight * 10 : 200)
  return deltaY
}

/** 行下标夹取到有效范围；空列表返回 -1 */
export function clampLineIndex(index: number, length: number): number {
  if (length <= 0) return -1
  return Math.max(0, Math.min(length - 1, index))
}
