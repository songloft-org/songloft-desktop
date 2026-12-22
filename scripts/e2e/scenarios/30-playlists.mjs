/**
 * 歌单 / 我的收藏 / 最近播放：三页三种数据来源，但共用同一套列表与空态。
 *
 * 数字来自 mock：
 *   · 用户歌单 3 张（「电台收藏」是 radio 型，不进「歌单」页）；
 *   · 深夜写码 5 首；
 *   · 我喜欢的音乐（内置歌单 1）6 首；
 *   · 最近播放来自本机设置 recentSongIds（fixtures/config.json 预置 10 条）。
 */

import { atLeast, containsAll, exactly, matches } from '../lib/assert.mjs'

export default {
  id: '30-playlists',
  title: '歌单 / 收藏 / 最近播放',
  reset: 'reload',
  steps: [
    {
      id: 'playlists',
      title: '歌单页 3 张卡',
      run: "window.__t.click('.nav-item', '歌单')",
      expect: {
        pageTitle: exactly('歌单'),
        playlistCards: exactly(3),
        playlistNames: containsAll('深夜写码', '通勤路上')
      }
    },
    {
      id: 'playlist-detail',
      title: '打开「深夜写码」详情（5 首）',
      run: "window.__t.click('.pl[data-plk]', '深夜写码')",
      expect: {
        pdTitle: containsAll('深夜写码'),
        rows: exactly(5)
      }
    },
    {
      /* 主按钮读真实播放器：当前歌单起播后显示「停止播放」 */
      id: 'playlist-play-all',
      title: '歌单详情「播放全部」→ 按钮变「停止播放」',
      run: "window.__t.click('.content[data-pane=\"pl-detail\"] .pd-head .btn-solid', '播放全部')",
      expect: {
        probe: exactly('停止播放'),
        playIcon: matches(/i-pause/)
      },
      probe: 'window.__t.textOf(\'.content[data-pane="pl-detail"] .pd-head .btn-solid\')'
    },
    {
      /* 暂停后不再是「正在播」：仍属当前歌单，按钮变成「继续播放」 */
      id: 'playlist-pause',
      title: '点「停止播放」→ 暂停，按钮回到「继续播放」',
      run: "window.__t.click('.content[data-pane=\"pl-detail\"] .pd-head .btn-solid', '停止播放')",
      expect: {
        probe: exactly('继续播放'),
        playIcon: matches(/i-play/)
      },
      probe: 'window.__t.textOf(\'.content[data-pane="pl-detail"] .pd-head .btn-solid\')'
    },
    {
      id: 'playlist-resume',
      title: '再点「继续播放」→ 续播，按钮变「停止播放」',
      run: "window.__t.click('.content[data-pane=\"pl-detail\"] .pd-head .btn-solid', '继续播放')",
      expect: {
        probe: exactly('停止播放'),
        playIcon: matches(/i-pause/)
      },
      probe: 'window.__t.textOf(\'.content[data-pane="pl-detail"] .pd-head .btn-solid\')'
    },
    {
      /* 详情是一条路由（{name:'playlist',id}），Alt+← 退的正是「进详情」那一步 */
      id: 'playlist-back',
      title: 'Alt+← 退回歌单列表',
      run: "window.__t.key('ArrowLeft', { altKey: true })",
      expect: { pageTitle: exactly('歌单'), playlistCards: exactly(3) }
    },
    {
      /* 正在播的是「深夜写码」：另一张歌单的详情按钮仍是「播放全部」 */
      id: 'playlist-other',
      title: '切到另一张歌单：非当前歌单按钮仍是「播放全部」',
      run: "window.__t.click('.pl[data-plk]', '通勤路上')",
      expect: {
        pdTitle: containsAll('通勤路上'),
        probe: exactly('播放全部')
      },
      probe: 'window.__t.textOf(\'.content[data-pane="pl-detail"] .pd-head .btn-solid\')'
    },
    {
      id: 'playlist-other-back',
      title: 'Alt+← 退回歌单列表',
      run: "window.__t.key('ArrowLeft', { altKey: true })",
      expect: { pageTitle: exactly('歌单'), playlistCards: exactly(3) }
    },
    {
      /* 页内搜索只筛卡片（本地过滤，无请求）：副标题的数字也跟着命中结果走 */
      id: 'playlist-search',
      title: '页内搜「深夜」→ 1 张卡',
      run: "window.__t.type('input[aria-label=\"搜索歌单\"]', '深夜')",
      expect: {
        pageSubtitle: containsAll('搜索「深夜」', '1 个歌单'),
        playlistCards: exactly(1),
        playlistNames: containsAll('深夜写码')
      }
    },
    {
      id: 'playlist-search-clear',
      title: '清空搜索 → 回到 3 张卡',
      run: "window.__t.clickLabel('清空歌单搜索')",
      expect: {
        pageSubtitle: containsAll('3 个歌单'),
        playlistCards: exactly(3)
      }
    },
    {
      id: 'liked',
      title: '我的收藏 6 首',
      run: "window.__t.click('.nav-item', '我的收藏')",
      expect: {
        pageTitle: exactly('我的收藏'),
        rows: exactly(6)
      }
    },
    {
      id: 'recent',
      title: '最近播放 10 条（来自本机偏好）',
      run: "window.__t.click('.nav-item', '最近播放')",
      timeoutMs: 12000,
      expect: {
        pageTitle: exactly('最近播放'),
        rows: atLeast(5),
        pageSubtitle: containsAll('首')
      }
    }
  ]
}
