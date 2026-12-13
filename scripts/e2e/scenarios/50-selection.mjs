/**
 * 多选与右键菜单。
 *
 * 曲库列表没有行首复选框，多选完全是资源管理器语义：
 *   · 普通点击 = 只留一行；
 *   · Ctrl/Cmd 点击 = 增减；
 *   · Shift 点击 = 以**上一次不带 Shift 的落点**为锚点做区间，再 Shift 到近处要缩回来
 *     （锚点若被改写，这里会从 2 行变成 4 行 —— 这是本场景最值钱的一条）；
 *   · Ctrl+A：两段式全选（第一击选已加载、3 秒内第二击扩到整份）只对「还有未加载分页」的
 *     列表成立。本 fixture 只有 43 首（2 页），v2.0.5 起预取边距 640px —— 进页时哨兵就在
 *     预取区内，第二页随即自动拉完，「已加载」就是整份，Ctrl+A 一下全选（与下方
 *     grid-select-all 同款机制，见 use-select-all-shortcut 的分支注释）。
 *
 * 缩略图视图共用同一份语义（`LibraryList` 的 list / grid 两个分支都走 rowClick），
 * 只是多了一个可见入口：封面左上角的选择框，点它 = Ctrl+点击这张卡。所以上面那套
 * 断言在 grid 里要再来一遍（锚点会因切视图重挂而重置，正好验证「Shift 必须重新立锚点」）。
 *
 * 只选 1 首时**不出现**操作条：批量动作对单曲没有意义，那条只会盖住列表最后几行。
 */

import { atLeast, containsAll, excludes, exactly, hasText } from '../lib/assert.mjs'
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
      title: 'Ctrl+A：整份 43 首已加载，一下全选',
      /*
       * CI 教训（v2.0.5）：43 首 = 2 页，640px 预取边距下进页即自动拉完第二页。
       * 若不等 rows≥43 就按键，早到的第一击会选 30 行并弹「再按一次」——断言全飘。
       * 先等第二页落位，再按：按键那一刻 loaded 必然 = total，行为确定性成立。
       */
      run: `(async () => {
        for (let i = 0; i < 30; i += 1) {
          if (window.__t.counts().rows >= 43) break
          await new Promise((r) => setTimeout(r, 200))
        }
        if (window.__t.counts().rows < 43) return 'NOT_FOUND:full-list'
        return window.__t.key('a', { ctrlKey: true })
      })()`,
      expect: {
        selRows: exactly(43),
        selectionBars: exactly(1),
        selectionText: containsAll('已选 43 首'),
        listFooters: containsAll('已经到底了', '共 43 首')
      }
    },
    {
      id: 'select-all-second',
      title: 'Ctrl+A 再按：全选已完成，重复按下无副作用',
      /*
       * 两段式第二段（扩到整份）依赖「还有未加载分页」，本 fixture 达不成；
       * hook 走「一下全选」分支后，第二击在 armed=false 下再次全选同一批 ——
       * 选中集、操作条与文案必须原样不动（幂等）。真实多页曲库的两段式由
       * use-select-all-shortcut 的分支逻辑保证（!hasMore && loaded >= total 判定）。
       */
      run: "window.__t.key('a', { ctrlKey: true })",
      expect: {
        selRows: exactly(43),
        selectionBars: exactly(1),
        selectionText: containsAll('已选 43 首'),
        listFooters: excludes('再按一次')
      }
    },
    {
      id: 'clear-all',
      title: '清空选择',
      run: "window.__t.click('[data-e2e=\"selection-bar\"] button', '取消选择')",
      expect: { selRows: exactly(0), selectionBars: exactly(0) }
    },
    {
      id: 'grid-view',
      title: '切到缩略图视图：卡片带选择框与 hover 播放钮',
      /* 看法钮只有图标、没有文字（标签在 Tooltip 里），所以按位置点：列表 / 缩略图 / 文件夹 */
      run: "window.__t.click('.vsw button:nth-child(2)')",
      expect: {
        cards: atLeast(20),
        selCards: exactly(0),
        cardPicks: atLeast(20),
        cardPlays: atLeast(20)
      }
    },
    {
      id: 'grid-ctrl-one',
      title: '缩略图里 Ctrl 点第一张：选 1 张、不出操作条',
      run: "window.__t.modClick('.gs-card', 0, { ctrlKey: true })",
      expect: { selCards: exactly(1), pickedCards: exactly(1), selectionBars: exactly(0) }
    },
    {
      id: 'grid-ctrl-two',
      title: 'Ctrl 点第二张：操作条出现（已选 2 首）',
      run: "window.__t.modClick('.gs-card', 1, { ctrlKey: true })",
      expect: {
        selCards: exactly(2),
        pickedCards: exactly(2),
        selectionBars: exactly(1),
        selectionText: containsAll('已选 2 首')
      }
    },
    {
      id: 'grid-shift-range',
      title: 'Shift 点到第 6 张：区间 5 张（与列表同一套锚点语义）',
      run: "window.__t.modClick('.gs-card', 5, { shiftKey: true })",
      expect: { selCards: exactly(5), selectionText: containsAll('已选 5 首') }
    },
    {
      id: 'grid-pick-toggle',
      title: '点第 6 张左上角选择框：只减这一张，剩 4 张',
      /* 选择框没有「按序号点」的 helper：直接取第 6 张卡里的那颗按钮。
         `.click()` 返回 undefined，动作要显式回 'OK'（runner 按字符串判成功）。 */
      run: "(window.__t.vis('.gs-card')[5].querySelector('[data-pick]').click(), 'OK')",
      expect: {
        selCards: exactly(4),
        pickedCards: exactly(4),
        selectionText: containsAll('已选 4 首')
      }
    },
    {
      id: 'grid-select-all',
      title: '缩略图里 Ctrl+A：整份已加载，一下全选 43 张',
      /*
       * 与列表相同：进页即自动预取到 43 张（640px 边距下哨兵就在预取区内），Ctrl+A
       * 在 !hasMore && loaded >= total 时直接收尾，文案是「已选 43 首」而不是「已选中全部」。
       * 真实多页曲库的两段式行为由 use-select-all-shortcut 的分支逻辑保证。
       */
      run: "window.__t.key('a', { ctrlKey: true })",
      expect: {
        selCards: exactly(43),
        pickedCards: exactly(43),
        selectionBars: exactly(1),
        selectionText: containsAll('已选 43 首')
      }
    },
    {
      id: 'grid-clear',
      title: '清空选择并切回列表视图',
      run: "window.__t.click('[data-e2e=\"selection-bar\"] button', '取消选择')",
      expect: { selCards: exactly(0), selectionBars: exactly(0) }
    },
    {
      id: 'back-to-list',
      title: '切回列表视图（后面的右键菜单步骤按行断言）',
      /* 第一颗就是列表视图（与 _prelude 的 OPEN_LIBRARY 同口径） */
      run: "window.__t.click('.vsw button')",
      expect: { rows: atLeast(20) }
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
    },
    {
      id: 'ctx-artist-menu',
      title: '再次右键第一行（准备进歌手页）',
      run: "window.__t.ctx('.lt-row', 0)",
      expect: { menus: exactly(1) }
    },
    {
      id: 'ctx-artist-open',
      title: '「查看歌手」→ 歌手页：标题、专辑横带与歌曲列表都在',
      run: "window.__t.click('.rmenu [role=\"menuitem\"]', '查看歌手')",
      expect: {
        menus: exactly(0),
        entityPane: exactly('artist'),
        entityTitle: hasText(),
        entitySubtitle: hasText(),
        entityAlbumCards: atLeast(1),
        entityDots: exactly(0),
        entityListHead: containsAll('歌曲', '首'),
        entityRows: atLeast(1)
      }
    },
    {
      id: 'artist-grid',
      title: '歌手页切缩略图视图：卡片出来、行让位',
      run: "window.__t.clickLabel('缩略图视图')",
      expect: { entityCards: atLeast(1), entityRows: exactly(0) }
    },
    {
      id: 'artist-sort-open',
      title: '打开排序菜单（默认档是音轨顺序）',
      run: "window.__t.clickLabel('排序方式')",
      expect: { entitySort: exactly('音轨顺序') }
    },
    {
      id: 'artist-sort-name',
      title: '改按名称排序：档位文案跟着换，视图不变',
      run: "window.__t.click('.entity-sort-opt', '名称')",
      expect: { entitySort: exactly('名称'), entityCards: atLeast(1) }
    },
    {
      id: 'artist-back-to-list',
      title: '切回列表视图',
      run: "window.__t.clickLabel('列表视图')",
      expect: { entityRows: atLeast(1), entityCards: exactly(0) }
    },
    {
      id: 'artist-album-card',
      title: '点专辑横带第一张 → 专辑页',
      run: "window.__t.click('.entity-album')",
      expect: {
        entityPane: exactly('album'),
        entityTitle: hasText(),
        entityListHead: containsAll('曲目', '首'),
        entityRows: atLeast(1),
        entityAlbumCards: exactly(0)
      }
    },
    {
      id: 'album-back',
      title: '专辑页返回 → 回到歌手页（历史栈）',
      run: "window.__t.click('.entity-back')",
      expect: { entityPane: exactly('artist'), entityAlbumCards: atLeast(1) }
    },
    {
      id: 'artist-ctx-album-menu',
      title: '歌手页歌曲右键（新页面的菜单也要能用）',
      run: "window.__t.ctx('.lt-row', 0)",
      expect: { menus: exactly(1), menuItems: containsAll('播放', '查看专辑') }
    },
    {
      id: 'artist-ctx-album-open',
      title: '「查看专辑」→ 专辑页',
      run: "window.__t.click('.rmenu [role=\"menuitem\"]', '查看专辑')",
      expect: { menus: exactly(0), entityPane: exactly('album'), entityRows: atLeast(1) }
    },
    {
      id: 'album-back-again',
      title: '返回歌手页，再返回曲库（历史逐级退回）',
      run: "window.__t.click('.entity-back')",
      expect: { entityPane: exactly('artist') }
    },
    {
      id: 'artist-back-to-library',
      title: '歌手页返回曲库：列表回到基线',
      run: "window.__t.click('.entity-back')",
      expect: { entityPane: exactly(''), rows: atLeast(20) }
    }
  ]
}
