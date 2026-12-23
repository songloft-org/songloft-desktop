/**
 * 版本号比较。
 *
 * 只做「谁更新」这一件事，而且刻意做得保守：认不出来的写法一律判「不比它新」。
 * 宁可少提示一次更新，也不要拿一个看不懂的字符串去吓用户（后端版本里就有 `dev`、
 * `mock-2026.10.12` 这类非语义化写法）。
 */

/** 抠出数字部分：`v1.2.3` / `1.2.3-rc.1` / `1.2` → [1,2,3] / [1,2,3] / [1,2,0]；认不出返回 null */
function parseVersion(value: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(value.trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)]
}

/**
 * `left` 与 `right` 比较：left 更新返回 1，相等返回 0，更旧返回 -1，认不出返回 null。
 *
 * 只比前三段数字（缺段按 0 补）。与 `isNewerVersion` 共用同一个解析口径。
 */
export function compareVersions(left: string, right: string): number | null {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (!a || !b) return null
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1
  }
  return 0
}

/**
 * `latest` 是否比 `current` 新。
 *
 * 数字部分相同时判「不新」——`1.1.0-rc.1` 不高于 `1.1.0`，正式版不该被预发布版催着升。
 */
export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) === 1
}
