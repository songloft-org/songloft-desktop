import type { UpdateMode } from '@shared/ipc'
import { isNewerVersion } from '@shared/version'

/**
 * 启动时那次客户端更新检查该怎么处理。
 *
 * - `skip`：不联网（关闭更新档）或查到了也不该说话（没新版本 / 版本号认不出来）
 * - `notify`：只提示一句「有新版本」（仅检查档）
 * - `download`：交给 useClientUpdate 静默下好（自动下载档）
 *
 * 单独抽成纯函数是为了把「档位 × 版本比较」这四个分支测掉 —— 它决定的是启动时要不要
 * 发请求、要不要冒泡，错一次就是每天给 GitHub 刷一遍或者永远不提示。
 */
export type BackgroundUpdatePlan = 'skip' | 'notify' | 'download'

export function planBackgroundUpdate(
  mode: UpdateMode,
  latestTag: string | null | undefined,
  currentVersion: string | null | undefined
): BackgroundUpdatePlan {
  // 关闭更新：一个请求都不该发出去（调用方在读代理之前就会先问这一句）
  if (mode === 'off') return 'skip'
  // 任一版本读不到 / 认不出来：宁可少提示一次，也不要拿半截数据判断「有新版本」
  if (!latestTag || !currentVersion) return 'skip'
  if (!isNewerVersion(latestTag, currentVersion)) return 'skip'
  return mode === 'download' ? 'download' : 'notify'
}
