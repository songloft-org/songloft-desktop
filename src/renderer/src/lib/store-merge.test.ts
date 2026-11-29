import { describe, expect, it } from 'vitest'
import { mergeStoreEntries, storeIdentity } from './store-merge'
import type { StoreExt } from './extensions'

function row(id: string, entryPath: string, name: string, github = false): StoreExt {
  return {
    id,
    entryPath,
    name,
    version: '1.0.0',
    author: '',
    desc: '',
    source: github ? 'GitHub 发现' : '官方源',
    sourceKind: github ? 'github' : undefined,
    tone: 'g1'
  }
}

const ids = (rows: StoreExt[]): string[] => rows.map((r) => r.id)

describe('mergeStoreEntries', () => {
  it('保留订阅源原序，GitHub 条目接在末尾', () => {
    const result = mergeStoreEntries(
      [row('r1', 'miot', '智能音箱'), row('r2', 'radio', '电台时光')],
      [row('g1', 'weather', '天气', true), row('g2', 'note', '便签', true)]
    )
    expect(ids(result.entries)).toEqual(['r1', 'r2', 'g1', 'g2'])
    expect(result.githubCount).toBe(2)
  })

  it('同名同入口跨源重复时保留订阅源那条，GitHub 那条不进列表', () => {
    const registry = row('r1', 'radio', '电台时光')
    const result = mergeStoreEntries(
      [registry],
      [row('g1', 'radio', '电台时光', true), row('g2', 'weather', '天气', true)]
    )
    expect(ids(result.entries)).toEqual(['r1', 'g2'])
    expect(result.entries[0]).toBe(registry)
    expect(result.githubCount).toBe(1)
  })

  it('入口与名称都 trim 并忽略大小写', () => {
    const result = mergeStoreEntries(
      [row('r1', 'Radio', ' 电台时光 ')],
      [row('g1', ' radio ', '电台时光', true)]
    )
    expect(ids(result.entries)).toEqual(['r1'])
    expect(result.githubCount).toBe(0)
    expect(storeIdentity(row('x', ' Radio ', ' 电台时光 '))).toBe(
      storeIdentity(row('y', 'radio', '电台时光'))
    )
  })

  it('同入口但名字不同视为两个项目，都保留', () => {
    const result = mergeStoreEntries(
      [row('r1', 'radio', '电台时光')],
      [row('g1', 'radio', '另一个电台', true)]
    )
    expect(ids(result.entries)).toEqual(['r1', 'g1'])
  })

  it('同名但入口不同视为两个项目，都保留', () => {
    const result = mergeStoreEntries(
      [row('r1', 'radio', '电台时光')],
      [row('g1', 'radio2', '电台时光', true)]
    )
    expect(ids(result.entries)).toEqual(['r1', 'g1'])
  })

  it('GitHub 一侧自身重复也只留第一条，保留其发现排序', () => {
    const first = row('g1', 'weather', '天气', true)
    const result = mergeStoreEntries(
      [],
      [first, row('g2', 'weather', '天气', true), row('g3', 'note', '便签', true)]
    )
    expect(ids(result.entries)).toEqual(['g1', 'g3'])
    expect(result.entries[0]).toBe(first)
  })

  it('不修改入参数组', () => {
    const registry = [row('r1', 'miot', '智能音箱')]
    const github = [row('g1', 'miot', '智能音箱', true)]
    mergeStoreEntries(registry, github)
    expect(registry).toHaveLength(1)
    expect(github).toHaveLength(1)
  })
})
