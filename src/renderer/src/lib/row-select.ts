/**
 * 行点击的多选语义，照 Windows 资源管理器（旧 renderer SongTable.handleRowClick 同口径）：
 *   · 单击                → 只留这一行
 *   · Ctrl / ⌘ 单击       → 单独增减这一行，其余不动
 *   · Shift 单击          → 从锚点到这一行整段替换选择
 *   · Ctrl + Shift 单击   → 把这一段叠到已有选择上，不丢掉原来选的那些
 *
 * 纯函数：不持有任何状态。锚点（上一次**不带 Shift** 的点击落点）由调用方记账 ——
 * ★ 锚点必须是「上一次不带 Shift 的点击」，不能拿选中集的末项顶替：按住 Shift 先点远处、
 *   再点近处时，末项口径会把区间越收越小，而 Windows 里区间始终绕同一个锚点伸缩。
 * ★ 锚点会过期，唯一的情形是列表变短到锚点那一行不再存在（删歌 / 换筛选）。这时当作
 *   没有锚点、退回单击语义，否则会拿一个越界下标铺出一条几千项的空区间。
 * ★ 结果一律按行号顺序整理：连点的先后不该决定「播放选中」放出来的顺序。
 *
 * 消费方：LibraryCore 的 useExplorerRowClick（列表/缩略图行）与 LibraryViews 的
 * FolderSongs（文件夹视图的歌行）—— 两个入口共享同一套语义，保证视图间一致。
 */

/** 行点击事件里用得到的修饰键位（真 MouseEvent 是它的超集） */
export interface RowClickModifiers {
  ctrlKey?: boolean | null
  metaKey?: boolean | null
  shiftKey?: boolean | null
}

export interface ExplorerSelectParams {
  /** 当前可见行（按行号序） */
  songs: readonly { id: string }[]
  /** 已选中集（未启用多选时为 null/undefined，退回单击语义） */
  selection: ReadonlySet<string> | null | undefined
  /** 当前锚点行号（可能过期，由这里做边界校验） */
  anchor: number | null
  /** 被点击的行号 */
  index: number
  /** 未启用多选时的单击语义（点哪行播哪行的选中高亮，由调用方自己定） */
  onSelect?: (id: string, event: never) => void
  /**
   * 选择集变化：ids 已按行号顺序整理；第二个参数是本次生效的锚点（Shift 时不动）。
   * ★ 允许缺省：缺省即「这一页没启用多选」，按下述单击语义退回 onSelect ——
   *   调用方**不要**用 `?? (() => undefined)` 兜底，那会把这条分支永久堵死（见 useExplorerRowClick）。
   */
  onChange?: (ids: string[], anchor: number | null) => void
  /** 锚点落账（调用方存进 ref；Shift 分支不调用 —— 锚点不动） */
  setAnchor: (index: number) => void
}

export function explorerSelect<E extends RowClickModifiers = RowClickModifiers>({
  songs,
  selection,
  anchor,
  index,
  event,
  onSelect,
  onChange,
  setAnchor
}: Omit<ExplorerSelectParams, 'event' | 'onSelect'> & {
  event: E
  onSelect?: (id: string, event: E) => void
}): void {
  const song = songs[index]
  if (!song) return
  if (!onChange) {
    onSelect?.(song.id, event)
    return
  }

  const additive = !!(event.ctrlKey || event.metaKey)
  const validAnchor = anchor != null && anchor >= 0 && anchor < songs.length ? anchor : null
  const current = selection ? Array.from(selection) : []
  /** 结果一律按行号顺序整理（叠加合并也重排：selection 里的顺序不保证与行号一致） */
  const byRow = (ids: string[]): string[] => {
    const order = new Map(songs.map((s, i) => [s.id, i] as const))
    return ids
      .filter((id) => order.has(id))
      .sort((a, b) => (order.get(a) as number) - (order.get(b) as number))
  }

  if (event.shiftKey && validAnchor !== null) {
    const [from, to] = validAnchor < index ? [validAnchor, index] : [index, validAnchor]
    const range: string[] = []
    for (let i = from; i <= to; i += 1) {
      const s = songs[i]
      if (s) range.push(s.id)
    }
    // 锚点不动：接着按 Shift 点，区间还是在同一个锚点上伸缩
    onChange(additive ? byRow(Array.from(new Set([...current, ...range]))) : range, validAnchor)
    return
  }

  if (additive) {
    const has = selection?.has(song.id) ?? false
    const next = has ? current.filter((id) => id !== song.id) : byRow([...current, song.id])
    setAnchor(index)
    onChange(next, index)
    return
  }

  setAnchor(index)
  onChange([song.id], index)
}
