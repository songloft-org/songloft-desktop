/**
 * 外壳与启动：首屏落点、侧栏导航、设置入口、标题栏搜索、两个内容面、迷你形态的进出。
 *
 * 这个场景刻意放在最前面：它证明「应用真的起来了、会话真的恢复了、两个面都挂上了」，
 * 后面九个场景才有意义。迷你形态放在最后一步 —— 它会改窗口几何，虽然会还原，
 * 但让几何类断言（居中、覆盖）都在它之前跑完更稳。
 *
 * 口径：长列表只渲染视口附近的行（useRowWindow），所以「43 首」看页头副标题，
 * 不看 `.lt-row` 的个数（个数永远在 30 上下）。
 */

import { atLeast, containsAll, equals, exactly, hasText } from '../lib/assert.mjs'

export default {
  id: '00-shell',
  title: '外壳与启动',
  reset: 'reload',
  steps: [
    {
      id: 'home',
      title: '启动落在首页（自动登录生效）',
      expect: {
        homeTitle: exactly('首页'),
        pane: exactly('home'),
        navs: atLeast(5),
        auth: exactly('authenticated')
      }
    },
    {
      id: 'library',
      title: '侧栏进入曲库',
      run: "window.__t.click('.nav-item', '曲库')",
      expect: {
        pane: exactly('library'),
        pageTitle: exactly('曲库'),
        pageSubtitle: containsAll('全部 43 首'),
        rows: atLeast(20)
      }
    },
    {
      id: 'settings',
      title: '标题栏齿轮打开设置（八分区）',
      run: "window.__t.clickIcon('i-gear')",
      expect: {
        setTitle: exactly('设置'),
        settingsNav: equals('常规', '外观', '播放', '音乐库', '缓存', '网络', '快捷键', '关于')
      }
    },
    {
      id: 'search',
      title: '标题栏搜索 → 结果页',
      run: "(() => { const r = window.__t.type('input[aria-label=\"搜索歌曲、歌手、歌单\"]', '摇滚'); return r === 'OK' ? window.__t.submit('form[role=\"search\"]') : r })()",
      expect: {
        pageTitle: exactly('搜索结果'),
        pageSubtitle: containsAll('摇滚'),
        rows: exactly(12)
      }
    },
    {
      id: 'search-empty',
      title: '搜不到时的空态（不是一片白）',
      run: "(() => { const r = window.__t.type('input[aria-label=\"搜索歌曲、歌手、歌单\"]', '无此歌名'); return r === 'OK' ? window.__t.submit('form[role=\"search\"]') : r })()",
      expect: {
        rows: exactly(0),
        searchState: containsAll('没有找到相关结果')
      }
    },
    {
      id: 'search-leave',
      title: '返回上一页（回到设置）',
      run: "window.__t.click('button', '返回上一页')",
      expect: {
        setTitle: exactly('设置'),
        settingsNav: atLeast(8)
      }
    },
    {
      id: 'extensions-enter',
      title: '切到扩展面',
      run: "window.__t.click('.segment button', '扩展')",
      expect: {
        surface: exactly('extensions'),
        extSidebar: exactly(1),
        extRows: atLeast(1)
      }
    },
    {
      id: 'extensions-back',
      title: '切回原生面（保留上次页面）',
      run: "window.__t.click('.segment button', '音乐')",
      expect: {
        surface: exactly('native'),
        setTitle: exactly('设置')
      }
    },
    {
      id: 'mini-enter',
      title: '标题栏切迷你形态（同一窗口）',
      run: "window.__t.clickIcon('i-pip')",
      expect: {
        winForm: exactly('mini'),
        miniControls: exactly(9),
        miniTitle: hasText()
      }
    },
    {
      id: 'mini-restore',
      title: '迷你条还原主形态',
      run: "window.__t.click('.form-mini .m-win-actions button')",
      expect: {
        winForm: exactly('main'),
        miniControls: exactly(0),
        settingsNav: atLeast(8)
      }
    }
  ]
}
