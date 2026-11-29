/**
 * 搜索：标题栏入口 → 结果页 → 空态 → 返回。
 *
 * 关键点：
 *   · 搜索框只有标题栏那一个（搜索页没有页内再搜的输入框）；
 *   · 结果按「分组标题 + 数量」组织（歌曲 · 12），没有「命中 N 首」那种副标题；
 *   · 搜不到时必须给空态，而不是把列表清成一片白（与「还在加载」同形）。
 */

import { atLeast, containsAll, exactly } from '../lib/assert.mjs'
import { OPEN_LIBRARY } from './_prelude.mjs'

export default {
  id: '40-search',
  title: '搜索',
  reset: 'reload',
  steps: [
    {
      id: 'library',
      title: '从曲库出发',
      run: OPEN_LIBRARY,
      expect: { pageTitle: exactly('曲库'), rows: atLeast(20) }
    },
    {
      id: 'results',
      title: '搜「摇滚」→ 12 首 + 分组标题',
      run: "(() => { const r = window.__t.type('input[aria-label=\"搜索歌曲、歌手、歌单\"]', '摇滚'); return r === 'OK' ? window.__t.submit('form[role=\"search\"]') : r })()",
      expect: {
        pageTitle: exactly('搜索结果'),
        pageSubtitle: containsAll('关键词「摇滚」'),
        rows: exactly(12)
      },
      probe: "window.__t.innerTextOf('.content[data-pane=\"search\"]')"
    },
    {
      id: 'group-title',
      title: '结果里确实有「歌曲 · 12」分组',
      probe: "window.__t.innerTextOf('.content[data-pane=\"search\"]')",
      expect: {
        probe: containsAll('歌曲 · 12')
      }
    },
    {
      id: 'empty',
      title: '搜不存在的词 → 空态',
      run: "(() => { const r = window.__t.type('input[aria-label=\"搜索歌曲、歌手、歌单\"]', '无此歌名'); return r === 'OK' ? window.__t.submit('form[role=\"search\"]') : r })()",
      expect: {
        rows: exactly(0),
        searchState: containsAll('没有找到相关结果')
      }
    },
    {
      id: 'back',
      title: '返回上一页（回到曲库）',
      run: "window.__t.click('button', '返回上一页')",
      expect: {
        pane: exactly('library'),
        pageTitle: exactly('曲库'),
        pageSubtitle: containsAll('全部 43 首')
      }
    }
  ]
}
