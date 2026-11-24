/**
 * 页面数据新鲜度登记表（stale-while-revalidate 的轻量版）。
 *
 * 页面常驻保活后（App.tsx 的 visited + page-slot），「切回来重新请求」的时机由这里裁决：
 * - 数据首次拉成功 → markFresh(key)
 * - 之后每次回到页面（或 revision 变化）先问 isStale(key)：新鲜就什么都不做（零请求零渲染），
 *   过期了才静默重拉 —— 重拉前先 markFresh 占位，失败时 markStale 放行下一次重试。
 * - 手动刷新 / 数据写操作想让缓存作废 → markStale(key)。
 *
 * ★ 只登记「何时取的」，不存数据本身 —— 数据仍在各 store / 组件 state 里，
 *   这里不接管任何状态，组件卸载也不需要清理（过期判断与数据生死无关）。
 * ★ 纯时间戳比较，可测：单测里用 vi.setSystemTime 推时钟。
 */

/** 默认保鲜期：列表类数据 5 分钟内切回页面不重拉 */
export const RESOURCE_TTL_MS = 5 * 60 * 1000

const freshAt = new Map<string, number>()

/** 该键的数据是否已过期（或从未登记）。 */
export function isStale(key: string, ttl: number = RESOURCE_TTL_MS): boolean {
  const at = freshAt.get(key)
  return at === undefined || Date.now() - at >= ttl
}

/** 登记一次成功取数（从此刻起 ttl 内 isStale 为 false）。 */
export function markFresh(key: string): void {
  freshAt.set(key, Date.now())
}

/** 作废：下次 isStale 恒为 true（手动刷新 / 写操作后想让下一趟必发请求时用）。 */
export function markStale(key: string): void {
  freshAt.delete(key)
}

/** 便于测试与登出场景整体清空。 */
export function markAllStale(): void {
  freshAt.clear()
}
