/**
 * 桌面歌词窗设置菜单：**往哪边开**的纯几何判定。
 *
 * 为什么单独抽出来：这一段全是算术，而它又是整个「上翻」里最容易算错、也最难在本机
 * 实测的部分（能上翻的平台只有 X11 / Windows / macOS，本机是原生 Wayland，见
 * main/wayland.ts）。放到 shared/ 里就能直接单测，不必起窗口。
 *
 * ★ 输入里混着两种单位：屏幕侧的量（below / above）是 **DIP**，DOM 侧的量
 *   （menuH / menuTop / gearBottomInCard / cardH）是 **CSS px**，两者差一个 CSS zoom
 *   （uiScale）。换算**全部收在这个文件里**，DOM 那边只报原始值。
 *
 * ★ 三个方向的公式都是从同一件事推出来的：「菜单要占的那段，在窗口之外还剩多少」。
 *   · 向下：菜单从 `menuTop`（齿轮底边 + 缝）往下排，窗口底边之外还剩 `below`，
 *     窗口底边往下能长的极限就是 `below / zoom - menuTop`。
 *   · 向上：菜单从 `gearBottomInCard` 往上排。窗口顶边以上还剩 `above`，窗口内部
 *     齿轮底边以上还有 `gearBottomInCard` —— 两截加起来就是菜单在屏幕上能占的高度。
 *   · 另有一条整屏约束：窗口总高 = 卡片高 + 菜单超出卡片的那一截，不能比工作区还高
 *     （主进程会把高度钳到工作区高度，钳了就等于把菜单顶部裁掉）。所以取两者的小值。
 */
/** 菜单展开方向：向下（默认，贴齿轮下方） / 向上（上翻，贴齿轮上方） */
export type MenuDir = 'down' | 'up'

/** 菜单与工作区边缘留的缝（CSS px）—— 与钳高兜底里那 8px 同一口径 */
const EDGE = 8

export interface MenuPlacementInput {
  /** DIP：窗口顶 → 工作区底（含窗口自身高度）*/
  below: number
  /** DIP：窗口顶 → 工作区顶 */
  above: number
  /** CSS px：菜单的自然高度（内容撑出来的，不是钳过之后的）*/
  menuH: number
  /** CSS px：向下展开时菜单顶边到窗口顶的距离（= 齿轮底边 + 菜单缝）*/
  menuTop: number
  /** CSS px：齿轮底边到卡片顶的距离 */
  gearBottomInCard: number
  /** CSS px：字幕卡片的高度（向下展开时它等于窗口高）*/
  cardH: number
  /** CSS zoom（uiScale），非法值按 1 算 */
  zoom: number
  /** 本平台能不能编程改窗口位置（原生 Wayland 为 false）*/
  canReposition: boolean
}

export interface MenuPlacement {
  dir: MenuDir
  /**
   * 菜单的最大高度（CSS px）；`null` = 放得下、不钳。
   * ★ 与钳高兜底的老口径一致：这里给的是「可用高度上限」，可能为负（窗口已经出屏），
   *   渲染层照旧当 `maxHeight` 用 —— 负值在 CSS 里是非法声明、会被丢弃，与改动前同象。
   */
  cap: number | null
}

/**
 * 决定菜单往哪边开。
 *
 * 判定顺序（**先看下方，再考虑上翻**）：向下放得下就绝不上翻 —— 菜单贴着齿轮往下展开是
 * 更自然的手感，也更不容易挡住歌词。
 *
 * ★ 上翻的**三个前提缺一不可**：下方放不下、上方放得下、本平台能改窗口位置。
 *   最后一条正是原生 Wayland 的恒常失败点：那里 `canReposition === false`，于是这里的
 *   返回值永远是 `down`（可带 cap），与本改动之前的行为逐像素一致。
 */
export function decideMenuPlacement(input: MenuPlacementInput): MenuPlacement {
  const zoom = input.zoom > 0 ? input.zoom : 1
  const { below, above, menuH, menuTop, gearBottomInCard, cardH, canReposition } = input

  const roomDown = below / zoom - menuTop - EDGE
  if (roomDown >= menuH) return { dir: 'down', cap: null }
  if (!canReposition) return { dir: 'down', cap: roomDown }

  const roomUp = Math.min(
    // 窗口顶边之上还剩多少（上翻能长的极限）
    above / zoom + gearBottomInCard - EDGE,
    // 整屏约束：窗口总高不能超过工作区高
    (above + below) / zoom - cardH + gearBottomInCard - EDGE
  )
  if (roomUp >= menuH) return { dir: 'up', cap: null }

  // 两侧都放不下：挑空间更大的一侧，钳高滚动（条目永远滚得到）
  return roomUp > roomDown ? { dir: 'up', cap: roomUp } : { dir: 'down', cap: roomDown }
}

/**
 * 上翻时菜单底边距舞台底的距离（CSS px）= 卡片底边到齿轮底边那一段。
 *
 * 舞台（窗口）在上翻时是「卡片贴底、菜单长在卡片上方」，所以菜单用 `align-self: end`
 * 贴住舞台底、再往下推这么远，底边就正好落在齿轮底边上（与向下展开时顶边贴齿轮底边
 * 是同一个锚点，只是方向相反）。
 *
 * ★ 卡片高度是会变的（菜单里就能改字号 / 行数），所以这个值必须在卡片尺寸变化时重算。
 */
export function menuBottomInset(cardH: number, gearBottomInCard: number): number {
  return Math.max(0, cardH - gearBottomInCard)
}
