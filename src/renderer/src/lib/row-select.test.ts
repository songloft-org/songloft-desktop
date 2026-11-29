import { describe, expect, it, vi } from 'vitest'

import { explorerSelect } from './row-select'

/** 造 n 行歌（id = 's1'..'sn'） */
function rows(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}` }))
}
const ev = (mods: { ctrl?: boolean; shift?: boolean; meta?: boolean } = {}) => ({
  ctrlKey: mods.ctrl ?? false,
  metaKey: mods.meta ?? false,
  shiftKey: mods.shift ?? false
})

describe('explorerSelect —— 资源管理器式行选择', () => {
  it('单击：只留这一行，锚点落到这一行', () => {
    const onChange = vi.fn()
    const setAnchor = vi.fn()
    explorerSelect({
      songs: rows(5),
      selection: new Set(['s2', 's3']),
      anchor: 1,
      index: 4,
      event: ev(),
      onChange,
      setAnchor
    })
    expect(onChange).toHaveBeenCalledWith(['s5'], 4)
    expect(setAnchor).toHaveBeenCalledWith(4)
  })

  it('Ctrl 单击：未选中 → 增选，其余不动', () => {
    const onChange = vi.fn()
    explorerSelect({
      songs: rows(5),
      selection: new Set(['s2']),
      anchor: 1,
      index: 4,
      event: ev({ ctrl: true }),
      onChange,
      setAnchor: vi.fn()
    })
    // 按行号顺序整理：s2 在前、s5 在后
    expect(onChange).toHaveBeenCalledWith(['s2', 's5'], 4)
  })

  it('Ctrl 单击：已选中 → 移除，其余不动', () => {
    const onChange = vi.fn()
    explorerSelect({
      songs: rows(5),
      selection: new Set(['s2', 's5']),
      anchor: 1,
      index: 4,
      event: ev({ ctrl: true }),
      onChange,
      setAnchor: vi.fn()
    })
    expect(onChange).toHaveBeenCalledWith(['s2'], 4)
  })

  it('Shift 单击：从锚点整段替换选择；锚点不动（setAnchor 不被调用）', () => {
    const onChange = vi.fn()
    const setAnchor = vi.fn()
    explorerSelect({
      songs: rows(6),
      selection: new Set(['s1']),
      anchor: 1,
      index: 4,
      event: ev({ shift: true }),
      onChange,
      setAnchor
    })
    expect(onChange).toHaveBeenCalledWith(['s2', 's3', 's4', 's5'], 1)
    expect(setAnchor).not.toHaveBeenCalled()
  })

  it('Shift 单击：往锚点方向点（index < anchor）区间照样成立', () => {
    const onChange = vi.fn()
    explorerSelect({
      songs: rows(6),
      selection: new Set(),
      anchor: 4,
      index: 1,
      event: ev({ shift: true }),
      onChange,
      setAnchor: vi.fn()
    })
    expect(onChange).toHaveBeenCalledWith(['s2', 's3', 's4', 's5'], 4)
  })

  it('Ctrl + Shift 单击：区间叠到已有选择上，不丢原来选的', () => {
    const onChange = vi.fn()
    explorerSelect({
      songs: rows(8),
      selection: new Set(['s1', 's7']),
      anchor: 1,
      index: 4,
      event: ev({ ctrl: true, shift: true }),
      onChange,
      setAnchor: vi.fn()
    })
    expect(onChange).toHaveBeenCalledWith(['s1', 's2', 's3', 's4', 's5', 's7'], 1)
  })

  it('锚点越界（列表变短）：当作没有锚点，Shift 退回单击语义', () => {
    const onChange = vi.fn()
    const setAnchor = vi.fn()
    explorerSelect({
      songs: rows(3),
      selection: new Set(['s1']),
      anchor: 8, // 上一轮列表有 9 行，删歌后锚点悬空
      index: 2,
      event: ev({ shift: true }),
      onChange,
      setAnchor
    })
    expect(onChange).toHaveBeenCalledWith(['s3'], 2)
    expect(setAnchor).toHaveBeenCalledWith(2)
  })

  it('锚点为 null（从未点过）：Shift 退回单击语义', () => {
    const onChange = vi.fn()
    explorerSelect({
      songs: rows(4),
      selection: null,
      anchor: null,
      index: 1,
      event: ev({ shift: true }),
      onChange,
      setAnchor: vi.fn()
    })
    expect(onChange).toHaveBeenCalledWith(['s2'], 1)
  })

  it('⌘（macOS）与 Ctrl 等效', () => {
    const onChange = vi.fn()
    explorerSelect({
      songs: rows(4),
      selection: new Set(),
      anchor: null,
      index: 0,
      event: ev({ meta: true }),
      onChange,
      setAnchor: vi.fn()
    })
    expect(onChange).toHaveBeenCalledWith(['s1'], 0)
  })

  it('越界行号：直接忽略，不触发任何变化', () => {
    const onChange = vi.fn()
    const setAnchor = vi.fn()
    explorerSelect({
      songs: rows(3),
      selection: null,
      anchor: null,
      index: 10,
      event: ev(),
      onChange,
      setAnchor
    })
    expect(onChange).not.toHaveBeenCalled()
    expect(setAnchor).not.toHaveBeenCalled()
  })

  it('未启用多选（不传 onChange）：退回单击语义 onSelect', () => {
    const onSelect = vi.fn()
    const onChange = vi.fn()
    explorerSelect({
      songs: rows(3),
      selection: null,
      anchor: null,
      index: 1,
      event: ev({ ctrl: true }),
      onSelect,
      // @ts-expect-error 故意传 undefined 走「未启用」分支
      onChange: undefined,
      setAnchor: vi.fn()
    })
    expect(onSelect).toHaveBeenCalledWith('s2', expect.objectContaining({ ctrlKey: true }))
    expect(onChange).not.toHaveBeenCalled()
  })
})
