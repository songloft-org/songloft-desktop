/** 当前 CSS zoom（uiScale）：视口像素 ↔ layout 像素的倍率（尺寸上报方要用它换算） */
export function currentZoom(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).zoom || '1') || 1
}
