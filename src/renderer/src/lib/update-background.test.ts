import { describe, expect, it } from 'vitest'

import { planBackgroundUpdate } from './update-background'

describe('planBackgroundUpdate', () => {
  it('关闭更新：即使有新版本也不说话', () => {
    expect(planBackgroundUpdate('off', 'v9.0.0', '1.0.0')).toBe('skip')
  })

  it('仅检查更新：有新版本才提示', () => {
    expect(planBackgroundUpdate('check', 'v1.1.0', '1.0.0')).toBe('notify')
    expect(planBackgroundUpdate('check', 'v1.0.0', '1.0.0')).toBe('skip')
    expect(planBackgroundUpdate('check', 'v0.9.0', '1.0.0')).toBe('skip')
  })

  it('自动下载更新：有新版本才下载', () => {
    expect(planBackgroundUpdate('download', 'v2.0.0', 'v1.9.9')).toBe('download')
    expect(planBackgroundUpdate('download', 'v1.9.9', 'v2.0.0')).toBe('skip')
  })

  it('版本读不到或认不出来：一律跳过，不当成有新版本', () => {
    expect(planBackgroundUpdate('check', null, '1.0.0')).toBe('skip')
    expect(planBackgroundUpdate('check', 'v1.1.0', null)).toBe('skip')
    expect(planBackgroundUpdate('download', 'latest', '1.0.0')).toBe('skip')
    expect(planBackgroundUpdate('download', 'v1.1.0', 'dev')).toBe('skip')
  })
})
