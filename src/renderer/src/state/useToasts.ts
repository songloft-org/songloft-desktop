/** 轻量提示条（替代 Flutter 端的 SnackBar/Toast） */

import { create } from 'zustand'

/** 四类提示：成功 / 错误 / 警告 / 信息，ToastHost 按各自动配色与图标渲染 */
export type ToastTone = 'info' | 'success' | 'warning' | 'error'

export interface Toast {
  id: number
  message: string
  tone: ToastTone
  /** 可选的一行补充说明（错误详情） */
  detail?: string
  /** 出场动画进行中：ToastHost 据此挂淡出样式，占位保留到真正摘除为止 */
  leaving?: boolean
}

interface ToastState {
  toasts: Toast[]
  push: (message: string, tone?: ToastTone, detail?: string) => void
  dismiss: (id: number) => void
}

/** 自动关闭的等待时长（需求口径：默认 3 秒；含 detail 的错误也一样，可手动关） */
const TTL = 3000

/** 出场动画时长：过了这段时间才把条目从列表里真正摘掉（占位期间不跳位） */
const LEAVE_MS = 200

let nextId = 1

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (message, tone = 'info', detail) => {
    const id = nextId++
    set((state) => ({ toasts: [...state.toasts, { id, message, tone, detail }] }))
    setTimeout(() => get().dismiss(id), TTL)
  },
  /*
   * 两段式移除：先标记 leaving（淡出动画占着位），动画走完才真正摘除 ——
   * 直接 filter 的话，后面的条目会瞬间跳上来，多连弹时整列都在抖。
   */
  dismiss: (id) => {
    const target = get().toasts.find((t) => t.id === id)
    if (!target || target.leaving) return
    set((state) => ({
      toasts: state.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t))
    }))
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }))
    }, LEAVE_MS)
  }
}))

/** 非组件上下文（store 内部、事件回调）里也能弹提示 */
export function toast(message: string, tone: ToastTone = 'info', detail?: string): void {
  useToasts.getState().push(message, tone, detail)
}
