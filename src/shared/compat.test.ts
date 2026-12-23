/**
 * 服务端兼容契约的单测。
 *
 * 钉住三档判定：低于最低支持版本 → `unsupported`；高于已验证版本 → `untested`
 * （只提示不拦截）；认不出的写法（dev / mock-… / 空）→ `unknown` 且不提示。
 */

import { describe, expect, it } from 'vitest'

import { MIN_SERVER_VERSION, TESTED_SERVER_VERSION, serverCompatibility } from './compat'

describe('serverCompatibility', () => {
  it('最低支持版本与已验证版本之间判兼容', () => {
    expect(serverCompatibility(MIN_SERVER_VERSION).level).toBe('ok')
    expect(serverCompatibility(`v${MIN_SERVER_VERSION}`).level).toBe('ok')
    expect(serverCompatibility(TESTED_SERVER_VERSION).level).toBe('ok')
    expect(serverCompatibility(TESTED_SERVER_VERSION).message).toBeNull()
  })

  it('低于最低支持版本判不支持，并给出需要升级的文案', () => {
    const result = serverCompatibility('v2.13.1')
    expect(result.level).toBe('unsupported')
    expect(result.message).toContain('2.13.2')
    expect(result.message).toContain('2.13.1')
  })

  it('高于已验证版本只提示未验证，不判不支持', () => {
    const result = serverCompatibility('v9.0.0')
    expect(result.level).toBe('untested')
    expect(result.message).toContain(TESTED_SERVER_VERSION)
  })

  it('认不出的写法 / 空值一律 unknown 且不提示', () => {
    for (const raw of [null, undefined, '', 'dev', 'mock-2026.10.12', 'abc1234']) {
      const result = serverCompatibility(raw)
      expect(result.level).toBe('unknown')
      expect(result.message).toBeNull()
    }
  })
})
