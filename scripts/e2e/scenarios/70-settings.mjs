/**
 * 设置：八个分区的顺序 / 内容，以及两个更新弹窗。
 *
 * 设置页是**单页长滚动**（所有分区常驻 DOM，左栏只是锚点），所以判「当前在哪」
 * 靠 `.set-nav` 上的 active 与吸顶面包屑；内容断言用分区 id 限定（#sec-cache 等），
 * 否则「整页文字里碰巧有 640 MB」也会过。
 *
 * 更新弹窗按**结构**断言，不钉「检查成功」那句话：客户端更新要访问 GitHub，
 * 巡检与 CI 都会把它阻断（见 lib/cdp.mjs），能确定的只有本机版本与底部按钮。
 */

import { atLeast, containsAll, equals, exactly } from '../lib/assert.mjs'

export default {
  id: '70-settings',
  title: '设置与更新弹窗',
  reset: 'reload',
  steps: [
    {
      id: 'settings-open',
      title: '打开设置（八分区顺序）',
      run: "window.__t.clickIcon('i-gear')",
      expect: {
        setTitle: exactly('设置'),
        settingsNav: equals('常规', '外观', '播放', '音乐库', '缓存', '网络', '快捷键', '关于')
      }
    },
    {
      id: 'cache',
      title: '缓存分区：服务端统计与本机缓存都在',
      run: "window.__t.click('.set-nav button.n', '缓存')",
      timeoutMs: 12000,
      expect: {
        settingsActive: exactly('缓存'),
        progressBars: atLeast(2)
      },
      probe: "window.__t.innerTextOf('#sec-cache')"
    },
    {
      id: 'cache-values',
      title: '缓存数值来自后端 / 主进程（不是兜底值）',
      probe: "window.__t.innerTextOf('#sec-cache')",
      expect: {
        probe: containsAll(
          '137 个文件',
          '640 MB',
          '2 GB',
          '/var/lib/songloft/music_cache',
          '转码码率'
        )
      }
    },
    {
      id: 'network',
      title: '网络分区：三条代理都读到了非默认值',
      run: "window.__t.click('.set-nav button.n', '网络')",
      expect: { settingsActive: exactly('网络') },
      probe: "window.__t.innerTextOf('#net-proxy')"
    },
    {
      id: 'network-values',
      title: '代理值逐一对照 mock',
      probe: "window.__t.innerTextOf('#net-proxy')",
      expect: {
        probe: containsAll('192.168.1.9:7890', 'gh-proxy.example', '192.168.1.0/24')
      }
    },
    {
      id: 'shortcuts',
      title: '快捷键分区：清单与真实绑定一致',
      run: "window.__t.click('.set-nav button.n', '快捷键')",
      expect: { settingsActive: exactly('快捷键') },
      probe: "window.__t.innerTextOf('#sec-keys')"
    },
    {
      id: 'shortcuts-values',
      title: '快捷键条目齐全',
      probe: "window.__t.innerTextOf('#sec-keys')",
      expect: {
        probe: containsAll('空格', 'Esc', 'Alt', '全选')
      }
    },
    {
      id: 'about',
      title: '关于分区：两端版本与本机运行信息',
      run: "window.__t.click('.set-nav button.n', '关于')",
      timeoutMs: 12000,
      expect: { settingsActive: exactly('关于') },
      probe:
        "window.__t.innerTextOf('#about-version') + '\\n' + window.__t.innerTextOf('#about-log')"
    },
    {
      id: 'about-values',
      title: '后端版本只补一个 v、日志等级读到了 debug',
      probe:
        "window.__t.innerTextOf('#about-version') + '\\n' + window.__t.innerTextOf('#about-log')",
      expect: {
        probe: containsAll('服务器版本', 'v2.13.15', '客户端版本', '日志等级', '调试')
      }
    },
    {
      id: 'server-upgrade',
      title: '服务端更新弹窗：两条通道 + 发布说明',
      run: "window.__t.clickIn('#about-version', 'button', '检查更新')",
      timeoutMs: 15000,
      expect: {
        modals: exactly(1),
        modalTitles: containsAll('服务端更新'),
        modalText: containsAll('正式版 v1.5.0', '测试版 v1.6.0-dev.3', '缓存目录切换后立即生效')
      }
    },
    {
      id: 'server-upgrade-close',
      title: '关闭服务端更新弹窗',
      run: "window.__t.click('.set-dlg .sd-x')",
      expect: { modals: exactly(0) }
    },
    {
      id: 'client-update',
      title: '客户端更新弹窗：本机版本与底部动作',
      run: "window.__t.clickNth('#about-version button', '检查更新', 1)",
      timeoutMs: 15000,
      expect: {
        modals: exactly(1),
        modalTitles: containsAll('客户端更新'),
        modalText: containsAll('当前版本', '打开发布页')
      }
    },
    {
      id: 'client-update-close',
      title: '关闭客户端更新弹窗',
      run: "window.__t.click('.set-dlg .sd-x')",
      expect: { modals: exactly(0) }
    }
  ]
}
