import { describe, expect, it } from 'vitest'

import {
  applyPluginOrder,
  entryPathsOf,
  isDisplayable,
  isLynxPlugin,
  isTabVisible,
  MAX_OPTIONAL_TABS,
  pluginDisplayName,
  pluginFallbackHue,
  pluginIconPath,
  pluginPageUrl,
  pluginTipText,
  tabSlotsFull,
  tabSlotsUsed,
  tabVisiblePaths,
  toPlugin,
  toPluginList,
  toPluginTabConfig,
  toPluginTabConfigWire,
  withTabEntry,
  defaultPluginTabConfig,
  type JSPlugin,
  type PluginTabConfig
} from './plugin'

/**
 * 这批用例锁的是**顺序语义**，它是从上游 plugin_order.dart 原样搬过来的。
 *
 * 为什么值得单独测：这是一段「看起来怎么写都对」的纯函数，四条语义里有两条只在边界
 * 上才看得出来 —— 卸载竞态（order 里的孤儿条目）与新装插件落尾。写错任何一条的症状
 * 都是「插件顺序偶尔不对」，在界面上极难复现，也没人会去怀疑一个排序函数。
 */

function plugin(entryPath: string, extra: Partial<JSPlugin> = {}): JSPlugin {
  return {
    id: entryPath.length,
    name: entryPath.toUpperCase(),
    version: '1.0.0',
    description: '',
    author: '',
    homepage: '',
    license: '',
    entryPath,
    main: 'main.js',
    minHostVersion: '',
    permissions: [],
    icon: '',
    updateUrl: '',
    downloadUrl: '',
    renderEngine: '',
    status: 'active',
    filePath: '',
    createdAt: '',
    updatedAt: '',
    ...extra
  }
}

const names = (plugins: JSPlugin[]): string[] => plugins.map((p) => p.entryPath)

describe('applyPluginOrder', () => {
  it('order 为空时原样返回（顺序沿用后端）', () => {
    const list = [plugin('b'), plugin('a')]
    expect(names(applyPluginOrder(list, []))).toEqual(['b', 'a'])
  })

  it('按 entryPath 顺序重排', () => {
    const list = [plugin('a'), plugin('b'), plugin('c')]
    expect(names(applyPluginOrder(list, ['c', 'a', 'b']))).toEqual(['c', 'a', 'b'])
  })

  it('order 里已卸载的 entryPath 被跳过，不影响其余顺序', () => {
    const list = [plugin('a'), plugin('b')]
    expect(names(applyPluginOrder(list, ['gone', 'b', 'a']))).toEqual(['b', 'a'])
  })

  it('未列入 order 的插件按原相对顺序追加到末尾（新装插件落尾）', () => {
    const list = [plugin('a'), plugin('fresh'), plugin('b')]
    expect(names(applyPluginOrder(list, ['b', 'a']))).toEqual(['b', 'a', 'fresh'])
  })

  it('order 里重复的 entryPath 只取首个匹配位置', () => {
    const list = [plugin('a'), plugin('b')]
    expect(names(applyPluginOrder(list, ['a', 'a', 'b']))).toEqual(['a', 'b'])
  })

  it('不改入参（派生值不能被原地排序）', () => {
    const list = [plugin('a'), plugin('b')]
    applyPluginOrder(list, ['b', 'a'])
    expect(names(list)).toEqual(['a', 'b'])
  })

  it('没有 entryPath 的插件不参与排序（上游同样丢弃）', () => {
    const list = [plugin('a'), plugin(''), plugin('b')]
    expect(names(applyPluginOrder(list, ['b', 'a']))).toEqual(['b', 'a'])
  })
})

describe('isDisplayable', () => {
  it('只有启用的插件出现在入口位上', () => {
    expect(isDisplayable(plugin('a'))).toBe(true)
    expect(isDisplayable(plugin('a', { status: 'inactive' }))).toBe(false)
    // error 是「后端正在自愈」，入口点进去也是 503，故不展示
    expect(isDisplayable(plugin('a', { status: 'error' }))).toBe(false)
  })

  it('没有 entryPath 就不可能出现（缺它的插件页地址拼不出来）', () => {
    expect(isDisplayable(plugin(''))).toBe(false)
  })
})

describe('isLynxPlugin', () => {
  it('只认后端显式声明的 lynx，空串与 webview 都走普通 webview 路径', () => {
    expect(isLynxPlugin(plugin('a', { renderEngine: 'lynx' }))).toBe(true)
    expect(isLynxPlugin(plugin('a', { renderEngine: 'webview' }))).toBe(false)
    expect(isLynxPlugin(plugin('a', { renderEngine: '' }))).toBe(false)
  })

  it('不改变入口可见性：Lynx 插件照常按启用状态出现在侧栏', () => {
    const lynx = plugin('a', { renderEngine: 'lynx', status: 'active' })
    expect(isLynxPlugin(lynx)).toBe(true)
    expect(isDisplayable(lynx)).toBe(true)
  })
})

describe('toPlugin', () => {
  it('snake_case 线格式转成驼峰模型', () => {
    const model = toPlugin({
      id: 7,
      name: '示例',
      entry_path: 'demo',
      min_host_version: '1.2.0',
      render_engine: 'lynx',
      update_url: 'https://example.com/u',
      permissions: ['songs:read']
    })
    expect(model).toMatchObject({
      id: 7,
      name: '示例',
      entryPath: 'demo',
      minHostVersion: '1.2.0',
      renderEngine: 'lynx',
      updateUrl: 'https://example.com/u',
      permissions: ['songs:read']
    })
  })

  it('缺字段与未知 status 都有确定兜底（不让 undefined 漏进界面）', () => {
    const model = toPlugin({ id: '3' })
    expect(model.id).toBe(3)
    expect(model.entryPath).toBe('')
    expect(model.permissions).toEqual([])
    expect(model.status).toBe('inactive')
  })

  it('列表接口整体缺 plugins 时返回空数组', () => {
    expect(toPluginList(undefined)).toEqual([])
    expect(toPluginList(null)).toEqual([])
  })
})

describe('展示辅助', () => {
  it('name 为空时退回 entryPath，再退回 id', () => {
    expect(pluginDisplayName(plugin('demo'))).toBe('DEMO')
    expect(pluginDisplayName(plugin('demo', { name: '' }))).toBe('demo')
    expect(pluginDisplayName(plugin('', { name: '', id: 9 }))).toBe('插件 #9')
  })

  it('图标路径按 static 目录拼，没有图标就没有路径', () => {
    expect(pluginIconPath(plugin('demo', { icon: 'icon.svg' }))).toBe(
      '/api/v1/jsplugin/demo/static/icon.svg'
    )
    expect(pluginIconPath(plugin('demo'))).toBe('')
    expect(pluginIconPath(plugin('', { icon: 'a.png' }))).toBe('')
  })

  it('兜底色相稳定且落在 0–359', () => {
    expect(pluginFallbackHue('demo')).toBe(pluginFallbackHue('demo'))
    expect(pluginFallbackHue('demo')).toBeGreaterThanOrEqual(0)
    expect(pluginFallbackHue('demo')).toBeLessThan(360)
  })

  it('entryPathsOf 丢掉空 entryPath', () => {
    expect(entryPathsOf([plugin('a'), plugin(''), plugin('b')])).toEqual(['a', 'b'])
  })
})

/**
 * 悬停提示的文案。
 *
 * 锁它的理由与展示名相同：这是**唯一**能看到完整信息的地方（列表里名字与描述都被截断），
 * 而它的错法全是安静的那种 —— 少一行、留一个空的「作者 」、或者把「点名字进它的页面」
 * 说给一个根本点不开的插件听。
 */
describe('pluginTipText', () => {
  const full = plugin('demo', {
    name: '歌词补全',
    version: '1.2.0',
    author: 'edwin',
    license: 'MIT',
    description: '从公开源补全缺失的歌词与翻译',
    homepage: 'https://example.com/lyric-plus'
  })

  it('一行一个字段，顺序固定', () => {
    expect(pluginTipText(full).split('\n')).toEqual([
      '歌词补全 · v1.2.0',
      '作者 edwin · 许可 MIT',
      '点名字进它的页面',
      '从公开源补全缺失的歌词与翻译',
      '主页 https://example.com/lyric-plus'
    ])
  })

  it('空字段整行不出现，不留半截', () => {
    const bare = plugin('demo', { name: '豆瓣标签', version: '', author: '', license: '' })
    expect(pluginTipText(bare).split('\n')).toEqual(['豆瓣标签', '点名字进它的页面'])
  })

  it('只有作者没有许可时，那一行也成立', () => {
    expect(pluginTipText(plugin('demo', { author: 'edwin' })).split('\n')[1]).toBe('作者 edwin')
  })

  it('进不去的插件说的是原因，不是「点名字」', () => {
    const disabled = plugin('demo', { status: 'inactive', description: '描述' })
    // 作者与许可都没有 → 那一行整个不出现，原因行顶上来（不是留个空行）
    expect(pluginTipText(disabled).split('\n')).toEqual([
      'DEMO · v1.0.0',
      '已停用，启用后就能打开',
      '描述'
    ])
    expect(pluginTipText(disabled)).not.toContain('点名字')

    // 启用但没入口，是第三种说法（不是「已停用」）
    expect(pluginTipText(plugin('')).split('\n')[1]).toBe('这个扩展没有页面入口')
    expect(pluginTipText(plugin('', { status: 'error' })).split('\n')[1]).toBe(
      '运行异常，暂时打不开（后端在重试）'
    )
  })
})

/**
 * 导航栏 Tab 配置（服务端 tab_config 的 `plugin_tabs`）。
 *
 * 锁的是**整份覆盖写**这件事的边界：我们只增删自己这一条，其它条目（含已停用插件的、
 * 以及它们的先后位置）必须原样留在原地；写回时曲库 / 歌单这两项桌面端不拥有，也不能
 * 被改写。这几条错了不会报错，只会安静地改掉别的设备上的导航栏。
 */
describe('导航栏 Tab 配置', () => {
  const config = (pluginTabs: PluginTabConfig['pluginTabs'] = []): PluginTabConfig => ({
    showLibrary: true,
    showPlaylists: true,
    pluginTabs
  })

  it('线格式缺字段时回默认（曲库显示、没有插件 Tab）', () => {
    expect(toPluginTabConfig(undefined)).toEqual({
      showLibrary: true,
      showPlaylists: true,
      pluginTabs: []
    })
    expect(toPluginTabConfig({})).toEqual(defaultPluginTabConfig())
  })

  it('线格式剔掉空 entryPath 与重复项，name 缺失退回 entryPath', () => {
    const parsed = toPluginTabConfig({
      show_library: false,
      plugin_tabs: [
        { plugin_id: 1, entry_path: 'a', name: 'A' },
        { plugin_id: 2, entry_path: '', name: '空路径' },
        { plugin_id: 3, entry_path: 'a', name: '重复' },
        { plugin_id: 4, entry_path: 'b' }
      ]
    })
    expect(parsed.showLibrary).toBe(false)
    expect(parsed.pluginTabs).toEqual([
      { pluginId: 1, entryPath: 'a', name: 'A' },
      { pluginId: 4, entryPath: 'b', name: 'b' }
    ])
  })

  it('写回时 show_library / show_playlists 原样带回（桌面端不拥有这两项）', () => {
    const wire = toPluginTabConfigWire({
      showLibrary: false,
      showPlaylists: true,
      pluginTabs: [{ pluginId: 7, entryPath: 'demo', name: '示例' }]
    })
    expect(wire).toEqual({
      show_library: false,
      show_playlists: true,
      plugin_tabs: [{ plugin_id: 7, entry_path: 'demo', name: '示例' }]
    })
  })

  it('增一条：追加到末尾，其它条目与顺序不动', () => {
    const before = config([{ pluginId: 1, entryPath: 'a', name: 'A' }])
    const after = withTabEntry(before, plugin('b'), true)
    expect(after.pluginTabs.map((entry) => entry.entryPath)).toEqual(['a', 'b'])
    // 不改入参（派生值交给 React）
    expect(before.pluginTabs.map((entry) => entry.entryPath)).toEqual(['a'])
  })

  it('已在里面时原样返回（不把这一条挪到末尾）', () => {
    const before = config([
      { pluginId: 1, entryPath: 'a', name: 'A' },
      { pluginId: 2, entryPath: 'b', name: 'B' }
    ])
    expect(withTabEntry(before, plugin('a'), true)).toBe(before)
  })

  it('删一条：只剔它，停用插件的条目与顺序保留', () => {
    const before = config([
      { pluginId: 1, entryPath: 'a', name: 'A' },
      { pluginId: 2, entryPath: 'off', name: 'OFF' },
      { pluginId: 3, entryPath: 'c', name: 'C' }
    ])
    const after = withTabEntry(before, plugin('off'), false)
    expect(after.pluginTabs.map((entry) => entry.entryPath)).toEqual(['a', 'c'])
  })

  it('没有 entryPath 的插件不参与（返回同一份配置）', () => {
    const before = config()
    expect(withTabEntry(before, plugin(''), true)).toBe(before)
  })

  it('可见判定：未加载 / 空路径一律不显示', () => {
    const cfg = config([{ pluginId: 1, entryPath: 'a', name: 'A' }])
    expect(isTabVisible(cfg, 'a')).toBe(true)
    expect(isTabVisible(cfg, 'b')).toBe(false)
    expect(isTabVisible(cfg, '')).toBe(false)
    expect(isTabVisible(null, 'a')).toBe(false)
    expect([...tabVisiblePaths(null)]).toEqual([])
    expect([...tabVisiblePaths(cfg)]).toEqual(['a'])
  })

  it('名额口径与服务端一致：曲库 + 仅 active 的插件条目，停用与孤儿不占名额', () => {
    const plugins = [
      plugin('a'),
      plugin('b'),
      plugin('off', { status: 'inactive' }),
      plugin('err', { status: 'error' })
    ]
    const cfg = config([
      { pluginId: 1, entryPath: 'a', name: 'A' },
      { pluginId: 2, entryPath: 'off', name: 'OFF' },
      { pluginId: 3, entryPath: 'gone', name: 'GONE' }
    ])
    // 曲库 1 + active 的 a 1（off 停用、gone 已卸载都不算）
    expect(tabSlotsUsed(cfg, plugins)).toBe(2)
    expect(tabSlotsFull(cfg, plugins)).toBe(false)

    // 填满上限：曲库 + 9 条 active
    const many = Array.from({ length: MAX_OPTIONAL_TABS }, (_, index) =>
      plugin(`p${index}`)
    ) as JSPlugin[]
    const fullCfg = config(
      many.slice(0, MAX_OPTIONAL_TABS - 1).map((item, index) => ({
        pluginId: index + 1,
        entryPath: item.entryPath,
        name: item.name
      }))
    )
    expect(tabSlotsUsed(fullCfg, many)).toBe(MAX_OPTIONAL_TABS)
    expect(tabSlotsFull(fullCfg, many)).toBe(true)

    // 关掉曲库这一档，名额就多出来一个（服务端同样按 show_library 计）
    expect(tabSlotsFull({ ...fullCfg, showLibrary: false }, many)).toBe(false)
  })
})

describe('pluginPageUrl', () => {
  const ctx = { baseUrl: 'http://localhost:58091/', accessToken: 'tok' }

  it('带上 token、主题与 embed 标记，并去掉 baseUrl 的尾斜杠', () => {
    const url = pluginPageUrl(plugin('demo'), { ...ctx, theme: 'dark' })
    expect(url).toBe(
      'http://localhost:58091/api/v1/jsplugin/demo?access_token=tok&theme=dark&embed=1'
    )
  })

  it('embed 可显式关掉（独立打开插件页时）', () => {
    const url = pluginPageUrl(plugin('demo'), { ...ctx, embed: false })
    expect(url).not.toContain('embed=')
  })

  it('没有 entryPath 就没有地址（不拼出一个 404 路径）', () => {
    expect(pluginPageUrl(plugin(''), ctx)).toBe('')
  })
})
