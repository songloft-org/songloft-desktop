/**
 * 桌面端与服务端的「兼容契约」。
 *
 * 两边的版本号刻意**不互相跟随**：桌面端有自己的发布节奏，服务端版本号也不编码
 * API 兼容性（同一版本号下 main 可以领先几十个提交）。所以用一份显式声明代替
 * 「版本号看起来一样」的错觉：
 *   * `MIN_SERVER_VERSION`：桌面端全部已用接口最早齐备的稳定服务端版本。低于它
 *     提示升级服务端（不硬拦登录 —— 核心播放仍可用，部分功能会 404）。
 *   * `TESTED_SERVER_VERSION`：最近核对过的服务端版本。高于它不拦截，只提示未验证。
 *
 * 判据只在 `shared/` 里算一次：登录页探测、设置页、全局横幅共用同一份结论。
 */

import { compareVersions } from './version'

/**
 * 第一个覆盖桌面端全部已用接口的稳定服务端版本。
 *
 * 依据：`/settings/github-discovery-token` 在 v2.13.2 引入；`/songs/folders` 在 v2.12.1；
 * `/playlists/{id}/pin` 在 v2.11.6；`/songs/random` 在 v2.11.5。v2.13.2 起全部存在。
 */
export const MIN_SERVER_VERSION = '2.13.2'

/**
 * 最近一次核对过的服务端版本；比它更新只提示「未验证」，不拦截。
 *
 * 2.13.17 核对（v2.13.15 → v2.13.17）：`/songs/batch`、`/songs/{id}/play/v{revision}` 与
 * `Song.bypass_cache` / `media_revision`、`/songs` 的 `has_more` / `next_cursor` 均已接入。
 */
export const TESTED_SERVER_VERSION = '2.13.17'

export type ServerCompatLevel = 'ok' | 'untested' | 'unsupported' | 'unknown'

export interface ServerCompat {
  level: ServerCompatLevel
  /** 归一化前的服务端原始版本号（空/缺失为 null） */
  serverVersion: string | null
  minVersion: string
  testedVersion: string
  /** 需要向用户解释时的文案；`ok` / `unknown` 为 null */
  message: string | null
}

function display(version: string): string {
  return version.startsWith('v') ? version : `v${version}`
}

/**
 * 当前服务端版本与兼容契约的关系。
 *
 * 认不出的写法（`dev`、`mock-…`、空值）一律判 `unknown` 且不提示：宁可少说一句，
 * 也不要拿一个看不懂的字符串去吓用户（与 `shared/version.ts` 的保守口径一致）。
 */
export function serverCompatibility(raw: string | null | undefined): ServerCompat {
  const serverVersion = (raw ?? '').trim() || null
  const base = {
    serverVersion,
    minVersion: MIN_SERVER_VERSION,
    testedVersion: TESTED_SERVER_VERSION
  }
  if (!serverVersion) return { ...base, level: 'unknown', message: null }

  const minCompare = compareVersions(serverVersion, MIN_SERVER_VERSION)
  if (minCompare == null) return { ...base, level: 'unknown', message: null }
  if (minCompare < 0) {
    return {
      ...base,
      level: 'unsupported',
      message: `服务端版本过低：客户端需要 ${display(MIN_SERVER_VERSION)} 及以上（当前 ${display(
        serverVersion
      )}），请先升级服务端`
    }
  }

  const testedCompare = compareVersions(serverVersion, TESTED_SERVER_VERSION)
  if (testedCompare != null && testedCompare > 0) {
    return {
      ...base,
      level: 'untested',
      message: `服务端版本高于已验证的 ${display(TESTED_SERVER_VERSION)}，尚未验证兼容性`
    }
  }
  return { ...base, level: 'ok', message: null }
}
