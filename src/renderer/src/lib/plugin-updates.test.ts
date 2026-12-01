import { describe, expect, it } from 'vitest'

import type { JSPlugin } from '@shared/plugin'

import type { StoreExt } from './extensions'
import {
  mergePluginUpdates,
  prunePluginUpdates,
  selfPluginUpdate,
  updatesFromStoreRows
} from './plugin-updates'

const plugin = (id: number, entryPath: string, version = '1.0.0'): JSPlugin => ({
  id,
  name: `插件${id}`,
  version,
  description: '',
  author: 'tester',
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
  updatedAt: ''
})

const row = (over: Partial<StoreExt> = {}): StoreExt => ({
  id: 'row',
  name: '插件',
  version: '2.0.0',
  author: 'tester',
  desc: '',
  entryPath: 'demo',
  source: '社区源',
  installed: true,
  hasUpdate: true,
  ...over
})

describe('updatesFromStoreRows', () => {
  it('订阅源条目按 entryPath 落到本机插件，并带上升级参数', () => {
    const updates = updatesFromStoreRows(
      [
        row({
          version: '2.0.0',
          downloadUrl: 'https://example.com/demo.zip',
          sourceUrl: 'https://example.com/registry.json'
        })
      ],
      [plugin(7, 'demo', '1.0.0')]
    )
    expect(updates[7]).toEqual({
      version: '2.0.0',
      source: 'registry',
      downloadUrl: 'https://example.com/demo.zip',
      sourceUrl: 'https://example.com/registry.json',
      githubProxy: undefined,
      githubRepoId: undefined
    })
  })

  it('GitHub 条目保留代理与仓库 id，供升级后回填来源', () => {
    const updates = updatesFromStoreRows(
      [row({ sourceKind: 'github', version: '3.1.0', githubRepoId: 42 })],
      [plugin(7, 'demo')],
      { githubProxy: 'https://ghfast.top/' }
    )
    expect(updates[7]).toMatchObject({
      version: '3.1.0',
      source: 'github',
      githubProxy: 'https://ghfast.top/',
      githubRepoId: 42
    })
  })

  it('没装 / 没说有更新 / 本机找不到入口的行都不进表', () => {
    const installed = [plugin(7, 'demo')]
    expect(updatesFromStoreRows([row({ installed: false })], installed)).toEqual({})
    expect(updatesFromStoreRows([row({ hasUpdate: false })], installed)).toEqual({})
    expect(updatesFromStoreRows([row({ entryPath: 'another' })], installed)).toEqual({})
    expect(updatesFromStoreRows([row({ version: '' })], installed)).toEqual({})
  })
})

describe('mergePluginUpdates', () => {
  it('更高版本胜出，同版本保留先到的那份', () => {
    const base = { 7: { version: '2.0.0', source: 'registry' as const } }
    expect(mergePluginUpdates(base, { 7: { version: '2.1.0', source: 'self' } })[7]?.version).toBe(
      '2.1.0'
    )
    expect(mergePluginUpdates(base, { 7: { version: '1.9.0', source: 'self' } })[7]).toBe(base[7])
    expect(mergePluginUpdates(base, { 7: { version: '2.0.0', source: 'self' } })[7]).toBe(base[7])
  })

  it('剪枝只留仍在本机装着的插件', () => {
    const updates = {
      7: { version: '2.0.0', source: 'registry' as const },
      8: { version: '1.1.0', source: 'github' as const }
    }
    expect(prunePluginUpdates(updates, [plugin(7, 'demo')])).toEqual({ 7: updates[7] })
  })

  it('自带更新源的结果统一成同一张表', () => {
    expect(selfPluginUpdate(7, '2.0.0')).toEqual({ 7: { version: '2.0.0', source: 'self' } })
    expect(selfPluginUpdate(7, '')).toEqual({})
  })
})
