/**
 * 身份永远稳定的回调包装。
 *
 * ★ 为什么需要：长列表的行组件加了 `memo`，而父级传下去的 `onPlay` / `onFav` /
 *   `onMore` 若每次渲染都新建箭头函数，memo **一行都命中不了** —— 等于白加。
 *   给这些函数逐个补 `useCallback` 也能解决，但它们的闭包里握着十几个 state，
 *   补漏一个依赖就是「点到旧数据」那类极难查的 bug。
 *
 * ★ 这里的取舍：包装函数的身份固定（`useCallback(..., [])`），每次渲染只把最新的
 *   函数体写进 ref。于是调用时永远是最新闭包，而父级传给行组件的引用永远不变。
 *   代价是这个函数**不能**进别处的依赖数组（它本来就不该进 —— 它表示「这一列动作」，
 *   不是某一帧的计算结果）。
 */
import { useCallback, useRef } from 'react'

export function useStableCallback<T extends (...args: never[]) => unknown>(fn: T): T {
  const latest = useRef(fn)
  latest.current = fn
  return useCallback(((...args: Parameters<T>) => latest.current(...args)) as T, [])
}
