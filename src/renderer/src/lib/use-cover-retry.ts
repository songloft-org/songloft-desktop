import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useCoverEpoch } from '@/state/cover-epoch'
import { coverRetryDelay, withCoverRetryToken } from './cover-retry'

/**
 * 封面图的「失败自愈」：有界退避重试 + 环境好转时再试一轮。
 *
 * ★ 为什么重试要放在 hook 里而不是 `<img onError>` 里：放弃重试的那一刻元素已经不再渲染
 *   （`failed` 为真），挂在元素上的定时器会随卸载一起消失，重试链就断了。定时器必须活在
 *   组件级。
 * ★ 为什么需要「环境好转」这一路：退避只有 1s/3s/8s，覆盖不了「用户过一分钟才把后端起来」。
 *   纪元（state/cover-epoch）在窗口重新获得焦点 / 用户开始操作 / 登录成功 / 曲库刷新时 +1，
 *   **只对当前 still-failed 的图**换地址再来一轮，成功过的图零额外请求。
 * ★ 换地址而不是原地重发：同一地址可能命中失败/强缓存（后端封面 1 年 max-age），
 *   原地重发有时连请求都不发（见 lib/cover-retry 的 withCoverRetryToken）。
 */

export interface CoverRetryInput {
  /** 已由 buildCoverUrl 拼好的绝对地址（本 hook 只负责追加重试参数） */
  base: string
  /** 这个地址能不能追加重试参数：只对本机后端的相对路径资源为真（见 CoverImg） */
  allow: boolean
}

export interface CoverRetryState {
  /** 当前该用的地址：重试轮次里会多一个 `_cr=N` */
  src: string
  /** 这一轮已经放弃：调用方该退到渐变/占位图。环境好转时会自动复位 */
  failed: boolean
  /** 这一次请求刚失败、还在等下一轮重试：调用方此刻也别把这张 `<img>` 留在 DOM 里 */
  broken: boolean
  onError: () => void
  onLoad: () => void
}

export function useCoverRetry({ base, allow }: CoverRetryInput): CoverRetryState {
  const epoch = useCoverEpoch((state) => state.epoch)
  /** 只在重试轮次里非零：`_cr=0` 等于原地址，首次加载走的就是原地址（缓存才有意义） */
  const [token, setToken] = useState(0)
  const [failed, setFailed] = useState(false)
  /**
   * 这一次请求失败、但还在等下一轮重试（`failed` 还没置位）。
   *
   * ★ 必须单独一个 state：`onError` 到下一次重试之间有 1s / 3s / 8s，这段窗口里
   *   `<img>` 若还挂着失败的地址，Chromium 会在它左上角画出「破碎图片」图标 ——
   *   批量没封面的歌（404）时整页卡片都在闪这个图标。立刻隐藏，等换地址再挂回来。
   */
  const [broken, setBroken] = useState(false)

  /** 本轮连续失败次数（onLoad 归零）；不进 state，它不参与渲染 */
  const attemptRef = useRef(0)
  const failedRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  const clearTimer = useCallback(() => {
    if (timerRef.current === null) return
    window.clearTimeout(timerRef.current)
    timerRef.current = null
  }, [])

  // 地址本身换了（token 刷新 / 换服务器 / cover_url 变了）：上一轮的定时器与失败态都作废
  useEffect(() => {
    clearTimer()
    attemptRef.current = 0
    failedRef.current = false
    setFailed(false)
    setToken(0)
  }, [base, allow, clearTimer])

  // 卸载时别把定时器留到下一次挂载
  useEffect(() => clearTimer, [clearTimer])

  const onLoad = useCallback(() => {
    clearTimer()
    attemptRef.current = 0
    failedRef.current = false
    setBroken(false)
  }, [clearTimer])

  const onError = useCallback(() => {
    clearTimer()
    // 先撤掉这张图：等待重试的这段时间里不该让浏览器画破碎图标
    setBroken(true)
    const delay = coverRetryDelay(attemptRef.current)
    if (delay === null) {
      // 退避用尽：这一轮认输，露出底下的渐变/占位；纪元信号会给它下一次机会
      failedRef.current = true
      setFailed(true)
      return
    }
    attemptRef.current += 1
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setFailed(false)
      setToken((value) => value + 1)
    }, delay)
  }, [clearTimer])

  /*
   * 环境好转：只救**还停在失败态**的图。failed 走 ref 而不是依赖数组 ——
   * 若把 failed 放进来，setFailed(true) 会立刻再触发本效果，变成无限重试。
   */
  useEffect(() => {
    if (!failedRef.current) return
    clearTimer()
    attemptRef.current = 0
    failedRef.current = false
    setFailed(false)
    setToken((value) => value + 1)
  }, [epoch, clearTimer])

  // 换地址 / 重试轮次推进：撤掉上一轮的隐藏态，让新地址那张图挂回去
  useEffect(() => {
    setBroken(false)
  }, [token, base, allow])

  const src = useMemo(() => withCoverRetryToken(base, token, allow), [base, token, allow])

  return { src, failed, broken, onError, onLoad }
}
