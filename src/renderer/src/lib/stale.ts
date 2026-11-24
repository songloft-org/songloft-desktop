import { useEffect, useRef } from 'react'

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

/**
 * 页面保活后的「切回来」重拉裁决：active 变 true 且登记已过期才调用 reload。
 *
 * ★ 首跑跳过：延迟挂载保证「首次访问才挂载」，挂载那一趟页面自己会拉数据
 *   （useInfiniteRemote 首挂第一页 / mount effect），这里再来一遍就是重复请求。
 * ★ jobs 走 ref：闭包里读到的永远是最新渲染的那份（client / 加载函数随时会换），
 *   而 effect 只盯 active 一个依赖。
 */
export function useStaleReload(active: boolean, jobs: { key: string; reload: () => void }[]): void {
  const everActive = useRef(false)
  const jobsRef = useRef(jobs)
  jobsRef.current = jobs
  useEffect(() => {
    if (!active) return
    if (!everActive.current) {
      everActive.current = true
      return
    }
    for (const job of jobsRef.current) {
      if (isStale(job.key)) job.reload()
    }
  }, [active])
}
