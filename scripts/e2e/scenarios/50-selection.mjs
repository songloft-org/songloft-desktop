/**
 * 多选与右键菜单。
 *
 * 曲库没有行首复选框，多选完全是资源管理器语义：
 *   · 普通点击 = 只留一行；
 *   · Ctrl/Cmd 点击 = 增减；
 *   · Shift 点击 = 以**上一次不带 Shift 的落点**为锚点做区间，再 Shift 到近处要缩回来
 *     （锚点若被改写，这里会从 2 行变成 4 行 —— 这是本场景最值钱的一条）；
 *   · Ctrl+A 两段式：第一下选已加载的 30 行，第二下（3 秒内）扩到整份 43 首。
 *
 * 只选 1 首时**不出现**操作条：批量动作对单曲没有意义，那条只会盖住列表最后几行。
 */

import { atLeast, containsAll, exactly } from '../lib/assert.mjs'
import { OPEN_LIBRARY } from './_prelude.mjs'

export default {
  id: '50-selection',
  title: '多选与右键菜单',
  reset: 'reload',
  steps: [
    {
      id: 'library',
      title: '进入曲库（列表视图基线）',
      run: OPEN_LIBRARY,
      expect: { rows: atLeast(20), libSub: exactly('全部') }
    },
    {
      id: 'select-one',
      title: 'Ctrl 点第一行：选 1 首、不出操作条',
      run: "window.__t.modClick('.lt-row', 0, { ctrlKey: true })",
      expect: { selRows: exactly(1), selectionBars: exactly(0) }
    },
    {
      id: 'select-two',
      title: 'Ctrl 点第二行：操作条出现（已选 2 首）',
      run: "window.__t.modClick('.lt-row', 1, { ctrlKey: true })",
      expect: {
        selRows: exactly(2),
        selectionBars: exactly(1),
        selectionText: containsAll('已选 2 首')
      }
    },
    {
      id: 'shift-range',
      title: 'Shift 点到第 6 行：区间 5 行',
      run: "window.__t.modClick('.lt-row', 5, { shiftKey: true })",
      expect: { selRows: exactly(5), selectionText: containsAll('已选 5 首') }
    },
    {
      id: 'shift-anchor',
      title: '同一个锚点收回第 3 行：2 行（锚点没被改写）',
      run: "window.__t.modClick('.lt-row', 2, { shiftKey: true })",
      expect: { selRows: exactly(2), selectionText: containsAll('已选 2 首') }
    },
    {
      id: 'clear',
      title: '「取消选择」收起操作条',
      run: "window.__t.click('[data-e2e=\"selection-bar\"] button', '取消选择')",
      expect: { selRows: exactly(0), selectionBars: exactly(0) }
    },
    {
      id: 'select-all-first',
      title: 'Ctrl+A 第一下：选已加载的 30 行',
      run: "window.__t.key('a', { ctrlKey: true })",
      expect: {
        selRows: exactly(30),
        selectionBars: exactly(1),
        selectionText: containsAll('30 首')
      }
    },
    {
      id: 'select-all-second',
      title: 'Ctrl+A 第二下：扩到整份 43 首',
      run: "window.__t.key('a', { ctrlKey: true })",
      timeoutMs: 12000,
      expect: {
        selectionBars: exactly(1),
        selectionText: containsAll('已选中全部 43 首')
      }
    },
    {
      id: 'clear-all',
      title: '清空选择',
      run: "window.__t.click('[data-e2e=\"selection-bar\"] button', '取消选择')",
      expect: { selRows: exactly(0), selectionBars: exactly(0) }
    },
    {
      id: 'context-menu',
      title: '右键菜单：条目文字齐全',
      run: "window.__t.ctx('.lt-row', 0)",
      expect: {
        menus: exactly(1),
        menuItems: containsAll(
          '播放',
          '下一首播放',
          '加入播放队列',
          '加入歌单',
          '收藏',
          '查看歌手',
          '查看专辑',
          '从曲库移除'
        ),
        menuDividers: atLeast(1)
      }
    },
    {
      id: 'context-menu-esc',
      title: 'Esc 关闭右键菜单',
      run: "window.__t.key('Escape')",
      expect: { menus: exactly(0) }
    }
  ]
}
