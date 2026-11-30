/**
 * 全局快捷键的安装点（主窗口装一次）。
 *
 * 判定在 `shortcuts.ts`（纯函数、有单测）；这里只负责：
 *   1. 从焦点元素算出 `typing` / `interactive` 两个上下文；
 *   2. 把动作落给调用方给的执行器。
 *
 * ★ 监听挂在 `window` 的最外层：页面里已经处理过的按键会带 `defaultPrevented`
 *   （菜单的 ↑/↓、滑条的 ←/→、歌词滑条的键盘定位），判定层直接让开。
 * ★ 执行器走 ref：App 每次渲染都会给一份新函数，不能让它们触发重装监听。
 */
import { useEffect, useRef } from 'react'

import { useAuth } from '@/state/useAuth'
import { useUi } from '@/state/useUi'

import { isTypingTarget } from './keyboard'
import { resolveShortcut, type ShortcutAction } from './shortcuts'

export type ShortcutHandlers = Record<ShortcutAction, () => void>

/** 焦点是否在可激活控件上：空格要让给他们（按钮的原生激活、菜单项、滑条） */
function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(
    target.closest(
      'button, a, summary, [role="button"], [role="menuitem"], [role="slider"], [role="switch"]'
    )
  )
}

export function useGlobalShortcuts(handlers: ShortcutHandlers): void {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const action = resolveShortcut(event, {
        typing: isTypingTarget(event.target),
        interactive: isInteractiveTarget(event.target),
        authenticated: useAuth.getState().status === 'authenticated',
        windowForm: useUi.getState().windowForm
      })
      if (!action) return
      event.preventDefault()
      handlersRef.current[action]()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
