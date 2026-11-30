/**
 * 「隐藏歌曲」那两件事：**怎么筛**与**页脚那句话怎么拼**。
 *
 * ★ 为什么单独抽出来：曲库、收藏、最近播放（还有文件夹视图）各自都有一份同样的判断 ——
 *   三处各写一遍的下场是「眼睛」开关在某一页不生效、或者页脚把「另有 3 首隐藏歌曲」写成
 *   「已显示 3 首」，而这种错不会报错，只是看着不对劲。
 * ★ 纯函数，不碰 store / 不碰 DOM；文案是界面契约的一部分（e2e 也按这几个字断言）。
 */

/** 能判断隐藏的行（曲库/收藏/最近播放的行都有这一位，见 lib/dataset 的 SongRow） */
interface Hideable {
  hid?: boolean
}

/** 隐藏了多少首（0 = 没有隐藏的，页脚不占那一格） */
export function countHidden<T extends Hideable>(rows: readonly T[]): number {
  let count = 0
  for (const row of rows) if (row.hid) count += 1
  return count
}

/**
 * 按「要不要显示隐藏歌曲」切开：`visible` 是列表该渲染的那些，`hidden` 是被藏起来的数量。
 *
 * ★ 数量与列表**一次算完**：分开算（先 filter 再 filter 数一遍）在大列表上要扫两遍，
 *   而且两处判据将来极易写成不一样的（例如一处用 `hid === true`、一处用 truthy）。
 */
export function splitHidden<T extends Hideable>(
  rows: readonly T[],
  showHidden: boolean
): { visible: T[]; hidden: number } {
  if (showHidden) return { visible: [...rows], hidden: countHidden(rows) }
  const visible: T[] = []
  let hidden = 0
  for (const row of rows) {
    if (row.hid) hidden += 1
    else visible.push(row)
  }
  return { visible, hidden }
}

/**
 * 页脚那句补充说明：` · 另有 N 首隐藏歌曲 · 点眼睛显示` / ` · 已显示 N 首隐藏歌曲（淡显并打标）`。
 *
 * ★ 0 首时返回空串 —— 页脚那一格没有内容，不要留一个孤零零的「 · 」。
 * ★ 已显示时要说「淡显并打标」：那些行确实在列表里，只是样式不同；只说「已显示 3 首」
 *   会让人以为是另外 3 行。
 */
export function hiddenSongsTail(hidden: number, showHidden: boolean): string {
  if (hidden <= 0) return ''
  return showHidden
    ? ` · 已显示 ${hidden} 首隐藏歌曲（淡显并打标）`
    : ` · 另有 ${hidden} 首隐藏歌曲 · 点眼睛显示`
}
