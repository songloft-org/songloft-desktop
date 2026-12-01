/**
 * 扩展面：管理 / 商店 / 订阅源 / 扩展页 webview。
 *
 * 断言口径：
 *   · 管理页三行来自插件列表 + 顺序端点 + 状态端点，**顺序与角标**一起断言；
 *   · 商店四张卡的动作文字是「按条目状态推出来的」四档，写死成一档就会红；
 *   · 行尾「更多操作」菜单弹出后必须**完整落在视口内**（位置由 rmenu.ts 算，下方放不下翻上方）；

 *   · 订阅源弹窗里 GitHub 发现那张卡的 Token 不能回填（只显示「已配置（末尾 WXYZ）」）；
 *   · 扩展页是 <webview>（独立进程），判据是「挂上了 + 蒙层撤了」，只判挂上会漏掉一直转圈。
 */

import { atLeast, containsAll, exactly, isTrue } from '../lib/assert.mjs'

export default {
  id: '80-extensions',
  title: '扩展面：管理 / 商店 / 扩展页',
  reset: 'reload',
  steps: [
    {
      id: 'extensions-manage',
      title: '切到扩展面：管理页三个插件',
      run: "window.__t.click('.segment button', '扩展')",
      timeoutMs: 12000,
      expect: {
        surface: exactly('extensions'),
        extRows: exactly(3),
        extNames: containsAll('电台时光机', '歌词补全', '豆瓣标签'),
        extBadges: containsAll('v2.0.1', 'v1.2.0', 'v0.9.3', '运行异常'),
        extSidebar: exactly(1)
      }
    },
    {
      /*
       * 社区源插件包里没有 updateUrl，管理页过去只认单插件检查接口，永远看不到更新；
       * 现在注册表自带的 has_update 回填共享表，歌词补全那行应显示「可更新 v1.3.0」。
       * 注册表是异步拉的，断言靠轮询等到它出现（不是靠前面的 manage 步骤顺带命中）。
       */
      id: 'manage-update-badge',
      title: '管理页显示订阅源扩展的更新徽标',
      timeoutMs: 15000,
      probe: "window.__t.texts('.ext-row .ext-badge')",
      expect: { probe: containsAll('可更新 v1.3.0') }
    },
    {
      /*
       * ⋯「更多操作」菜单的位置由 rmenu.ts 算：下方放不下翻上方、四周夹在视口内。
       * 这一步只证明「弹出来后完整可见」——菜单一旦回到「贴着行往下弹」的写法，
       * 最后一行（这条已禁用的插件）的菜单就会被 .ext-scroll 裁掉，探针立刻红。
       */
      id: 'manage-more-menu',
      title: '行尾「更多操作」菜单完整落在视口内',
      run: "window.__t.click('.ext-row:last-child [data-ext-more]')",
      probe:
        "(() => { const m = document.querySelector('.ext-menu'); if (!m) return false; const r = m.getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth })()",
      expect: {
        menus: exactly(1),
        menuItems: containsAll('启用', '常驻运行', '详情', '检查更新', '卸载'),
        probe: isTrue()
      }
    },
    {
      id: 'manage-more-menu-close',
      title: 'Esc 收起「更多操作」菜单',
      run: "window.__t.key('Escape')",
      expect: { menus: exactly(0) }
    },
    {
      id: 'extensions-store',
      title: '插件商店：四张卡与四档动作',
      run: "window.__t.click('button', '扩展商店')",
      timeoutMs: 15000,
      expect: {
        storeCards: exactly(4),
        storeNames: containsAll('封面墙', '歌词补全', '豆瓣标签', '专辑墙'),
        storeActions: containsAll('安装', '立即更新', '重新安装', '覆盖安装')
      }
    },
    {
      id: 'source-menu',
      title: '来源下拉：全部 → GitHub 发现 → 各 URL 源',
      run: "window.__t.clickLabel('筛选订阅源')",
      probe: "window.__t.texts('.sel-pop .sel-opt .sel-lb')",
      expect: {
        probe: containsAll('全部订阅源', 'GitHub 发现', '官方源', '私有源')
      }
    },
    {
      id: 'source-menu-close',
      title: 'Esc 收起来源下拉',
      run: "window.__t.key('Escape')",
      expect: { menus: exactly(0) }
    },
    {
      id: 'registries',
      title: '订阅源弹窗：GitHub 卡 + 两个 URL 源',
      run: "window.__t.click('button', '订阅源')",
      timeoutMs: 12000,
      expect: {
        modals: exactly(1),
        modalTitles: containsAll('管理订阅源'),
        modalText: containsAll('GitHub 发现', '已配置', 'WXYZ', '官方源', '私有源')
      }
    },
    {
      id: 'registries-close',
      title: '取消关闭订阅源弹窗',
      run: "window.__t.click('.rsm-dialog button', '取消')",
      expect: { modals: exactly(0) }
    },
    {
      id: 'plugin-page',
      title: '打开「歌词补全」：webview 挂上且蒙层撤掉',
      run: "window.__t.click('.ext-sidebar .nav-item', '歌词补全')",
      timeoutMs: 20000,
      expect: {
        pluginWebviews: exactly(1),
        pluginOverlays: exactly(0)
      }
    },
    {
      id: 'manage-keeps-page',
      title: '回扩展管理：扩展页只是藏起来，没有被销毁',
      run: "window.__t.click('.ext-sidebar .nav-item', '扩展管理')",
      timeoutMs: 8000,
      expect: {
        /* 挂在 DOM 里（1），但不在可见面里（0）—— 证明是「切显隐」而不是「卸载重建」 */
        pluginWebviewsAll: exactly(1),
        pluginWebviews: exactly(0)
      }
    },
    {
      id: 'reopen-page',
      title: '再点回同一扩展：页面仍在，立刻可见',
      run: "window.__t.click('.ext-sidebar .nav-item', '歌词补全')",
      timeoutMs: 8000,
      expect: {
        pluginWebviews: exactly(1),
        pluginOverlays: exactly(0)
      }
    },
    {
      id: 'back-native',
      title: '切回原生面',
      run: "window.__t.click('.segment button', '音乐')",
      expect: { surface: exactly('native'), navs: atLeast(5) }
    }
  ]
}
