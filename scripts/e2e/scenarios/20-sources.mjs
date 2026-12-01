/**
 * 曲库的四份内容与文件夹视图：
 *   服务器曲库（按标签）/ 服务器文件夹（按目录）/ 电台（流地址）/ 本机文件（收件箱）。
 *
 * 文件夹树是按 mock 的 file_path 真实分层建的：
 *   根 `music/` → 5 位歌手 → 各专辑 → 曲目。
 * 所以「进一层就 10 首」不成立（歌在专辑目录里），这里逐层进入并按目录数 / 歌数分层断言。
 *
 * 另一条重点是**页面槽保活**：切走再切回来，来源与筛选仍是离开时的样子。
 */

import { atLeast, containsAll, exactly } from '../lib/assert.mjs'
import { LOAD_ALL, OPEN_LIBRARY } from './_prelude.mjs'

export default {
  id: '20-sources',
  title: '曲库四份内容与文件夹',
  reset: 'reload',
  steps: [
    {
      id: 'library',
      title: '进入服务器曲库（列表视图基线）',
      run: OPEN_LIBRARY,
      expect: {
        pageTitle: exactly('曲库'),
        libSrc: exactly('服务器'),
        libSub: exactly('全部'),
        viewButtons: exactly(3),
        rows: atLeast(20)
      }
    },
    {
      id: 'load-all',
      title: '拉完分页（文件夹树只吃已加载的歌）',
      run: LOAD_ALL,
      timeoutMs: 15000,
      expect: { pageSubtitle: containsAll('已加载 43') }
    },
    {
      id: 'folder-view',
      title: '切「文件夹」视图（根是 music/）',
      run: "window.__t.clickIcon('i-folder')",
      expect: {
        folderRows: exactly(1),
        folderNames: containsAll('music'),
        crumbs: containsAll('服务器'),
        pageTitle: exactly('曲库'),
        viewButtons: exactly(3)
      }
    },
    {
      id: 'folder-music',
      title: '进入 music/（5 位歌手目录）',
      run: "window.__t.click('.frow.dir', 'music')",
      expect: {
        folderRows: exactly(5),
        folderNames: containsAll('陈屿', '野岸乐队'),
        crumbs: containsAll('服务器', 'music'),
        pageTitle: exactly('曲库')
      }
    },
    {
      id: 'folder-artist',
      title: '进入「陈屿」（两张专辑目录）',
      run: "window.__t.click('.frow.dir', '陈屿')",
      expect: {
        folderRows: exactly(2),
        folderNames: containsAll('夜航西飞', '旧唱片店'),
        crumbs: containsAll('陈屿')
      }
    },
    {
      id: 'folder-album',
      title: '进入专辑目录（曲目行出现）',
      run: "window.__t.click('.frow.dir', '夜航西飞')",
      expect: {
        rows: atLeast(1),
        crumbs: containsAll('夜航西飞')
      }
    },
    {
      /* 每一级目录都是一条路由（navigate 压栈），所以 Alt+← 应当退回上一级而不是离开曲库 */
      id: 'folder-back',
      title: 'Alt+← 退回上一级目录',
      run: "window.__t.key('ArrowLeft', { altKey: true })",
      expect: {
        folderRows: exactly(2),
        folderNames: containsAll('夜航西飞', '旧唱片店'),
        crumbs: containsAll('陈屿')
      }
    },
    {
      id: 'folder-root',
      title: '面包屑一步回到根目录',
      run: "window.__t.click('.crumbs button', '服务器')",
      expect: { folderRows: exactly(1), folderNames: containsAll('music') }
    },
    {
      id: 'radio',
      title: '来源切「电台」（2 个台）',
      run: "window.__t.click('.lib-src button', '电台')",
      expect: {
        libSrc: exactly('电台'),
        stations: exactly(2),
        stationNames: containsAll('城市之声', '午夜爵士'),
        pageTitle: exactly('曲库')
      }
    },
    {
      /*
       * ⋯「更多操作」与行右键弹出同一份菜单。⋯ 左键点击曾是回归盲区：触发器不在
       * closeSel 豁免里时，document 收起监听会把 React 刚开的菜单同帧关掉（表现为
       * 「点了没反应」，rmenu.ts 注释里的坑）——这条步骤就是它的守门员。
       * 曲库口径六项（含「删除电台」危险项）；收藏口径无删除，由 30-playlists 间接覆盖。
       */
      id: 'radio-more-menu',
      title: '电台行 ⋯「更多操作」菜单（曲库口径六项）',
      run: "window.__t.click('.rad [data-rad-more]')",
      expect: {
        menus: exactly(1),
        menuItems: containsAll(
          '播放',
          '下一首播放',
          '加入播放队列',
          '复制流地址',
          '收藏',
          '删除电台'
        )
      }
    },
    {
      id: 'radio-more-menu-close',
      title: 'Esc 收起电台菜单',
      run: "window.__t.key('Escape')",
      expect: { menus: exactly(0) }
    },
    {
      id: 'radio-ctx-menu',
      title: '电台行右键弹出同一份菜单',
      run: "window.__t.ctx('.rad', 0)",
      expect: { menus: exactly(1), menuItems: containsAll('播放', '复制流地址') }
    },
    {
      id: 'local',
      title: '来源切「本地」（空收件箱的空态）',
      run: "window.__t.click('.lib-src button', '本地')",
      expect: {
        libSrc: exactly('本地'),
        rows: exactly(0),
        emptyText: containsAll('列表是空的')
      }
    },
    {
      id: 'server-back',
      title: '来源切回「服务器」',
      run: "window.__t.click('.lib-src button', '服务器')",
      expect: {
        libSrc: exactly('服务器'),
        rows: atLeast(20),
        viewButtons: exactly(3),
        folderRows: exactly(0)
      }
    },
    {
      id: 'keepalive-filter',
      title: '筛成「网络」后切走，再切回来筛选仍在',
      run: "window.__t.click('.lib-sub button', '网络')",
      expect: { libSub: exactly('网络'), rows: exactly(2) }
    },
    {
      id: 'keepalive-leave',
      title: '切到歌单页',
      run: "window.__t.click('.nav-item', '歌单')",
      expect: { pageTitle: exactly('歌单') }
    },
    {
      id: 'keepalive-back',
      title: '切回曲库（页面槽保活，筛选没丢）',
      run: "window.__t.click('.nav-item', '曲库')",
      expect: {
        pageTitle: exactly('曲库'),
        libSub: exactly('网络'),
        rows: exactly(2)
      }
    }
  ]
}
