/**
 * 场景清单：顺序即执行顺序。
 *
 * 两条排序约束（别随意打乱）：
 *   · `00-shell` 最前：它证明应用真的起来了；
 *   · `90-auth` 最后：退出登录会把原生面整棵换成登录页，之后前面所有页面槽的
 *     筛选 / 滚动位置 / 文件夹路径都不再存在（重新登录后只剩首页）。
 *
 * 每个场景可以单独跑：`E2E_SCENARIOS=10-library pnpm run e2e`。
 */

import shell from './00-shell.mjs'
import library from './10-library.mjs'
import sources from './20-sources.mjs'
import playlists from './30-playlists.mjs'
import search from './40-search.mjs'
import selection from './50-selection.mjs'
import playback from './60-playback.mjs'
import settings from './70-settings.mjs'
import extensions from './80-extensions.mjs'
import auth from './90-auth.mjs'

export const SCENARIOS = [
  shell,
  library,
  sources,
  playlists,
  search,
  selection,
  playback,
  settings,
  extensions,
  auth
]
