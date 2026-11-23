import { create } from 'zustand'

export interface ConfirmOptions {
  title: string
  /** 正文：说清「会发生什么」，而不是只问「确定吗」 */
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
}

interface ConfirmState {
  options: ConfirmOptions | null
  resolve: ((ok: boolean) => void) | null
  ask: (options: ConfirmOptions) => Promise<boolean>
  answer: (ok: boolean) => void
}

/**
 * 自绘确认框的唯一入口。
 *
 * ★ 不用 `window.confirm`：原生弹窗在无边框 + 透明窗口里长得像另一个程序的对话框，
 *   而且它挡不住「样式跟着皮肤走」这件事（破坏性动作的文案与红色必须与界面同源）。
 * ★ 一个宿主（ConfirmDialogHost）挂在 App 上；任何地方 `await confirmDialog({...})` 都能问一句。
 */
export const useConfirm = create<ConfirmState>((set, get) => ({
  options: null,
  resolve: null,

  ask: (options) =>
    new Promise<boolean>((resolve) => {
      // 前一个还挂着时按「取消」收掉它，避免两份 resolve 都丢掉
      get().resolve?.(false)
      set({ options, resolve })
    }),

  answer: (ok) => {
    const { resolve } = get()
    set({ options: null, resolve: null })
    resolve?.(ok)
  }
}))

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return useConfirm.getState().ask(options)
}
