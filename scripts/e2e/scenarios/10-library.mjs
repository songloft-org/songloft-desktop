/**
 * 曲库（服务器）：列表基线、分页到底、类型筛选、七档排序、分类浏览与筛选。
 *
 * 两条容易写错的口径：
 *
 * 1. **`rows` 是「渲染出来的行」不是「总数」**：长列表走 useRowWindow，只挂视口附近
 *    几十行；总数看页头 `.vh-sub`（「服务器 · 全部 43 首（本地 41 · 网络 2）」）。
 *    想断言「真的到底了」要先滚到底把剩余分页拉完，再看表尾文字。
 * 2. **分类浏览吃的是「已加载」的那批歌**：一页 30 首时，流派「摇滚」只统计到这 30 首
 *    里的几首；要先 load-all，12 首这个数字才成立（mock 全库的摇滚是 12 首）。
 */

import { atLeast, containsAll, equals, exactly } from '../lib/assert.mjs'
import { LOAD_ALL, OPEN_LIBRARY } from './_prelude.mjs'

export default {
  id: '10-library',
  title: '曲库（服务器）',
  reset: 'reload',
  steps: [
    {
      id: 'library',
      title: '服务器 · 全部 43 首',
      run: OPEN_LIBRARY,
      expect: {
        pane: exactly('library'),
        pageTitle: exactly('曲库'),
        pageSubtitle: containsAll('服务器', '全部 43 首', '本地 41', '网络 2'),
        rows: atLeast(20),
        libSrc: exactly('服务器'),
        libSub: exactly('全部'),
        libSubLabels: equals('全部', '本地', '网络')
      }
    },
    {
      id: 'load-all',
      title: '滚到底拉完剩余分页（表尾「已经到底」）',
      run: LOAD_ALL,
      timeoutMs: 15000,
      expect: {
        pageSubtitle: containsAll('已加载 43'),
        listFooters: containsAll('已经到底了', '共 43 首')
      }
    },
    {
      id: 'type-local',
      title: '类型切「本地」（41 首）',
      run: "window.__t.click('.lib-sub button', '本地')",
      expect: {
        pageSubtitle: containsAll('本地 41 首'),
        rows: atLeast(20),
        libSub: exactly('本地')
      }
    },
    {
      id: 'type-network',
      title: '类型切「网络」（2 首）',
      run: "window.__t.click('.lib-sub button', '网络')",
      expect: {
        rows: exactly(2),
        pageSubtitle: containsAll('网络 2 首'),
        libSub: exactly('网络')
      }
    },
    {
      id: 'type-all',
      title: '类型切回「全部」',
      run: "window.__t.click('.lib-sub button', '全部')",
      expect: {
        pageSubtitle: containsAll('全部 43 首'),
        rows: atLeast(20),
        libSub: exactly('全部')
      }
    },
    {
      id: 'sort-menu',
      title: '排序下拉的七档与顺序',
      run: "window.__t.click('.lib-tools .sortdd button')",
      probe: "window.__t.texts('.lib-tools .dd-menu .dd-item .nm')",
      expect: {
        probe: equals('加入时间', '加入时间', '名称', '歌手', '专辑', '时长', '年份')
      }
    },
    {
      id: 'sort-name',
      title: '按名称排序（触发器文字跟着变）',
      run: "window.__t.click('.lib-tools .dd-menu .dd-item', '名称')",
      expect: { sortLabel: exactly('名称'), rows: atLeast(20) }
    },
    {
      id: 'sort-reset',
      title: '排序切回「加入时间 早→晚」',
      run: "(() => { const r = window.__t.click('.lib-tools .sortdd button'); return r === 'OK' ? window.__t.click('.lib-tools .dd-menu .dd-item', '早 → 晚') : r })()",
      expect: { sortLabel: exactly('加入时间'), rows: atLeast(20) }
    },
    {
      id: 'load-all-before-browse',
      title: '再拉完一遍（分类浏览只吃已加载的歌）',
      run: LOAD_ALL,
      timeoutMs: 15000,
      expect: { pageSubtitle: containsAll('已加载 43') }
    },
    {
      id: 'browse-open',
      title: '打开分类浏览（歌手维 5 个条目）',
      run: "window.__t.clickIcon('i-tag')",
      expect: {
        dimChips: equals('歌手', '专辑', '流派', '语种', '风格'),
        rows: exactly(5),
        dimEntryNames: containsAll('陈屿', '野岸乐队')
      }
    },
    {
      id: 'browse-genre',
      title: '切到流派维（条目名换成流派）',
      run: "window.__t.click('.dims .chip', '流派')",
      expect: {
        rows: exactly(5),
        dimEntryNames: containsAll('摇滚', '爵士')
      }
    },
    {
      id: 'genre-filter',
      title: '点流派「摇滚」→ 12 首 + 面包屑',
      run: "window.__t.click('.lt-row', '摇滚')",
      expect: {
        rows: exactly(12),
        crumbs: containsAll('流派', '摇滚'),
        fnavMeta: containsAll('12 首'),
        pageTitle: exactly('曲库')
      }
    },
    {
      id: 'genre-back',
      title: '面包屑退回流派条目列表',
      run: "window.__t.click('.crumbs button', '流派')",
      expect: { rows: exactly(5), dimEntryNames: containsAll('摇滚') }
    },
    {
      id: 'browse-close',
      title: '关掉分类浏览，回到全库视图',
      run: "window.__t.click('.dims .chip', '流派')",
      expect: {
        dimChips: equals(),
        pageSubtitle: containsAll('全部 43 首'),
        rows: atLeast(20)
      }
    },
    {
      /* 页内搜索是页面 state：输入后 300ms 防抖生效，断言靠轮询等它落定 */
      id: 'search',
      title: '页内搜「摇滚」→ 12 首 + 副标题带关键词',
      run: "window.__t.type('input[aria-label=\"搜索曲库\"]', '摇滚')",
      expect: {
        pageTitle: exactly('曲库'),
        pageSubtitle: containsAll('搜索「摇滚」', '12 首'),
        rows: exactly(12)
      }
    },
    {
      id: 'search-clear',
      title: '清空搜索 → 回到全部 43 首',
      run: "window.__t.clickLabel('清空曲库搜索')",
      expect: {
        pageSubtitle: containsAll('服务器', '全部 43 首'),
        rows: atLeast(20)
      }
    }
  ]
}
