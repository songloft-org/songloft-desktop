import type { ComponentPropsWithoutRef } from 'react'

import { cn } from '@/lib/cn'

/**
 * 按钮：**只做一件事** —— 把「哪个语义类 + 哪个修饰」翻译成一个 className。
 *
 * 为什么不让调用方自己写类串：`btn-soft` 这一类在 theme.css 里已经定义完整了，可调用方
 * 常常又把它的原子类原样贴一遍（`btn-soft bg-surface border-line … rounded-pill`）。
 * 那种重复不是「冗余」而是**失效**：改 theme.css 对它们毫无影响，两处定义迟早漂移。
 * 收敛到这个组件之后，视觉只有 theme.css 一个事实源。
 *
 * ★ 变体映射到**已有的**语义类，不新造视觉：btn-soft / btn-solid / lib-primary /
 *   btn-danger / btn-warn 都是界面里已经在用的那几套（见 theme.css 的 components 层）。
 *   新增变体前先问：theme.css 里有现成的吗？
 * ★ size='sm' 与 solid 对应 `.btn-soft.sm` / `.btn-danger.solid` 这类修饰类，
 *   它们不是独立的类，所以直接拼在语义类后面（tailwind-merge 不认它们，会原样保留）。
 */
const VARIANT = {
  /** 次要按钮：白底描边（曲库工具栏那一套） */
  soft: 'btn-soft',
  /** 主按钮（accent 实心，原型里「播放全部」「确定」） */
  solid: 'btn-solid',
  /** 设置页里的主键（.lib-primary 系列，带 sm / wide / join 修饰） */
  primary: 'lib-primary',
  /** 破坏性动作（删除、清空） */
  danger: 'btn-danger',
  /** 打断正在跑的任务（琥珀色） */
  warn: 'btn-warn'
} as const

export type ButtonProps = ComponentPropsWithoutRef<'button'> & {
  variant?: keyof typeof VARIANT
  /** 小号档：字号 9.5px / 内联尺寸，与并排的小主按钮同高 */
  size?: 'sm'
  /** 实心档（仅 danger / warn 有）：用于「确认删除」这类终态动作 */
  solid?: boolean
}

export function Button({
  variant = 'soft',
  size,
  solid = false,
  className,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(VARIANT[variant], size === 'sm' && 'sm', solid && 'solid', className)}
      {...rest}
    />
  )
}
