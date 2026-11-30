import { describe, expect, it } from 'vitest'

import {
  decideMenuPlacement,
  menuBottomInset,
  type MenuPlacementInput
} from './subtitle-menu-placement'

/**
 * 桌面歌词窗设置菜单的方向判定。
 *
 * ★ 这些用例覆盖的是**本机跑不到的那条路**（上翻只在 X11 / Windows / macOS 生效，
 *   本机是原生 Wayland）—— 所以它们不是「测过了就行」，而是那段代码唯一的安全网。
 * ★ 数字取自默认形态：字号 28 / 三行歌词 → 卡片高约 168，齿轮底边在卡片顶下约 31，
 *   菜单顶边 = 齿轮底边 + 4，菜单自然高约 245；默认摆放在屏幕底部，下方只剩 16px 边距。
 */
const base: MenuPlacementInput = {
  below: 184, // 默认底部摆放：窗口自身高度 168 + 16px 边距
  above: 900,
  menuH: 245,
  menuTop: 35, // 齿轮底边 31 + 菜单缝 4
  gearBottomInCard: 31,
  cardH: 168,
  zoom: 1,
  canReposition: true
}

describe('decideMenuPlacement', () => {
  it('下方放得下就向下，不钳高（不上翻去抢）', () => {
    expect(decideMenuPlacement({ ...base, below: 400 })).toEqual({ dir: 'down', cap: null })
  })

  it('下方放不下、上方放得下、平台能定位 → 上翻且不钳高', () => {
    // roomDown = 184 - 35 - 8 = 141 < 245；roomUp = 900 + 31 - 8 = 923
    expect(decideMenuPlacement(base)).toEqual({ dir: 'up', cap: null })
  })

  it('下方放不下但平台不能定位（原生 Wayland）→ 仍是向下 + 钳高，数值与改动前一致', () => {
    expect(decideMenuPlacement({ ...base, canReposition: false })).toEqual({
      dir: 'down',
      cap: 141 // 184 / 1 - 35 - 8 —— 与老实现的 menuCap 同一个算式
    })
  })

  it('两侧都放不下 → 挑空间更大的一侧钳高（这里上方更大）', () => {
    // roomDown = 141；roomUp = min(200 + 31 - 8, 384 - 168 + 31 - 8) = min(223, 239) = 223
    expect(decideMenuPlacement({ ...base, above: 200 })).toEqual({ dir: 'up', cap: 223 })
  })

  it('两侧都放不下且下方更大 → 回到向下钳高', () => {
    // roomUp = min(100 + 31 - 8, 284 - 168 + 31 - 8) = min(123, 139) = 123 < 141
    expect(decideMenuPlacement({ ...base, above: 100 })).toEqual({ dir: 'down', cap: 141 })
  })

  it('上方也放不下时不允许上翻（窗口会顶出屏幕顶）', () => {
    const p = decideMenuPlacement({ ...base, above: 40 })
    expect(p.dir).toBe('down')
  })

  it('zoom ≠ 1：屏幕侧的量按 zoom 折算成 CSS px', () => {
    // 2 倍缩放、下方 368 DIP = 184 CSS px → 与 zoom=1 的 184 给出同一个钳高
    expect(decideMenuPlacement({ ...base, below: 368, zoom: 2, canReposition: false }).cap).toBe(
      decideMenuPlacement({ ...base, below: 184, zoom: 1, canReposition: false }).cap
    )
    // 上翻同理：above 900 DIP 在 2 倍缩放下是 450 CSS px，足够 245 → 仍然上翻
    expect(decideMenuPlacement({ ...base, above: 900, zoom: 2 })).toEqual({ dir: 'up', cap: null })
    // above 400 DIP = 200 CSS px 就不够整份了，但上方仍比下方宽敞 → 上翻 + 钳高
    // roomUp = min(200 + 31 - 8, (400 + 184) / 2 - 168 + 31 - 8) = 147；roomDown = 49
    expect(decideMenuPlacement({ ...base, above: 400, zoom: 2 })).toEqual({
      dir: 'up',
      cap: 147
    })
  })

  it('zoom 给了非法值（0 / 负数）按 1 算，不产出 NaN / Infinity', () => {
    expect(decideMenuPlacement({ ...base, below: 400, zoom: 0 })).toEqual({
      dir: 'down',
      cap: null
    })
    // 两侧都放不下才会走到 cap 那条；zoom 非法当 1 用，cap 必须是个有限数
    const p = decideMenuPlacement({ ...base, below: 100, above: 10, zoom: -2 })
    expect(p.dir).toBe('down')
    expect(Number.isFinite(p.cap)).toBe(true)
  })

  it('边界相等算「放得下」（下方）', () => {
    // roomDown 恰好 = menuH：245 + 35 + 8 = 288
    expect(decideMenuPlacement({ ...base, below: 288 })).toEqual({ dir: 'down', cap: null })
  })

  it('边界相等算「放得下」（上方）；差 1px 就开始钳高', () => {
    // roomUp 恰好 = menuH：above + 31 - 8 = 245 → above = 222
    expect(decideMenuPlacement({ ...base, above: 222 })).toEqual({ dir: 'up', cap: null })
    // 221 差 1px：不再是「整份放得下」，退回钳高（仍挑上方，因为上方比下方宽敞）
    expect(decideMenuPlacement({ ...base, above: 221 })).toEqual({ dir: 'up', cap: 244 })
  })

  it('整屏约束：窗口总高超过工作区高时，上翻的可用高被那条更紧的约束压住', () => {
    // below(100) < cardH(168) 时，整屏那条更紧：1100 - 168 + 31 - 8 = 955
    // 菜单 980 放不下 → 退回钳高
    const p = decideMenuPlacement({ ...base, below: 100, above: 1000, menuH: 980 })
    expect(p).toEqual({ dir: 'up', cap: 955 })
  })
})

describe('menuBottomInset', () => {
  it('卡片底边到齿轮底边的那一段', () => {
    expect(menuBottomInset(168, 31)).toBe(137)
  })

  it('齿轮底边超过卡片高（极端字号）时钳到 0，不要负 margin', () => {
    expect(menuBottomInset(20, 31)).toBe(0)
  })
})
