/**
 * 封面「环境好转」纪元（cover epoch）。
 *
 * ★ 它解决的问题：客户端经常比后端先起来（本机服务还在启动 / 服务刚重启），那一刻所有
 *   封面请求都会失败。`CoverImg` 只在地址变化时复位失败态，而侧栏与首页的 `<img>` 是
 *   常驻的（页面保活只切 display，元素从不卸载）—— 于是「歌单页后来加载出来了，侧栏和
 *   首页永远是占位图」，只有重启应用才能恢复。
 * ★ 这里只做一件事：把「现在环境可能好了」这件事变成一个只增不减的号。`useCoverRetry`
 *   订阅它，**只让当前处于失败态的封面**换地址再试一次 —— 已经加载成功的图不受影响，
 *   所以不会凭空多出流量。
 * ★ 号源分两类：
 *     · 事件类（online / 窗口重新可见 / 获得焦点 / 用户开始操作）—— 带节流，避免连点抖动
 *       把失败封面刷成轮询；
 *     · 事实类（登录态变成 authenticated / 曲库 revision 变化）—— 强制 +1，它们本身就是
 *       「后端活着」的硬证据（后者意味着服务端刚跑完扫描或元数据刷新，封面很可能是这时
 *       才生成的）。
 */

import { create } from 'zustand'

import { useAuth } from './useAuth'
import { useLibrary } from './useLibrary'

/** 事件类信号的合并窗口：这段时间内的连点/连切只算一次 */
export const COVER_EPOCH_THROTTLE_MS = 8_000

export const useCoverEpoch = create<{ epoch: number }>(() => ({ epoch: 0 }))

let lastBumpAt = 0

/**
 * 让失败过的封面重试一轮。
 *
 * @param force 事实类信号用（登录成功 / 曲库刷新），不受节流限制；事件类信号走默认节流。
 */
export function bumpCoverEpoch(force = false): void {
  const now = Date.now()
  if (!force && now - lastBumpAt < COVER_EPOCH_THROTTLE_MS) return
  lastBumpAt = now
  useCoverEpoch.setState((state) => ({ epoch: state.epoch + 1 }))
}

/**
 * 安装一次「环境好转」信号（主窗口调用；歌词窗不放封面，不必装）。
 *
 * 返回 dispose：StrictMode 双挂载与 HMR 重跑都靠它退订，不要做成一次性守卫 ——
 * 清理后能重新装回来才是幂等的。
 */
export function installCoverRescueSignals(): () => void {
  if (typeof window === 'undefined') return () => {}

  const bump = (): void => bumpCoverEpoch()
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') bumpCoverEpoch()
  }

  window.addEventListener('online', bump)
  window.addEventListener('focus', bump)
  // 用户回来开始操作（点了/敲了任何地方）也是一个够强的「现在有网了」信号
  window.addEventListener('pointerdown', bump, { passive: true })
  window.addEventListener('keydown', bump)
  document.addEventListener('visibilitychange', onVisible)

  // 登录成功：bootstrap / 换服务器 / 登录页都经过 status → authenticated，
  // 这一步已经用一次真实请求确认过 token 可用，是「后端活着」最硬的证据。
  const unsubscribeAuth = useAuth.subscribe((state, prev) => {
    if (state.status === 'authenticated' && prev.status !== 'authenticated') {
      bumpCoverEpoch(true)
    }
  })
  // 曲库号 +1 = 服务端任务（扫描 / 元数据刷新）刚结束，封面往往就是这时才有的。
  const unsubscribeLibrary = useLibrary.subscribe((state, prev) => {
    if (state.revision !== prev.revision) bumpCoverEpoch(true)
  })

  return () => {
    window.removeEventListener('online', bump)
    window.removeEventListener('focus', bump)
    window.removeEventListener('pointerdown', bump)
    window.removeEventListener('keydown', bump)
    document.removeEventListener('visibilitychange', onVisible)
    unsubscribeAuth()
    unsubscribeLibrary()
  }
}
