import { describe, expect, it } from 'vitest'

import { focusActions, nextPhase, type FocusEvent, type FocusPhase } from './audio-focus-policy'

const PHASES: FocusPhase[] = ['idle', 'music', 'plugin']
const EVENTS: FocusEvent[] = ['music-start', 'music-stop', 'plugin-start', 'plugin-stop']

describe('nextPhase 的迁移真值表', () => {
  it('idle：只有 music-start 能带走相位', () => {
    expect(nextPhase('idle', 'music-start')).toBe('music')
    expect(nextPhase('idle', 'plugin-start')).toBe('plugin')
    expect(nextPhase('idle', 'music-stop')).toBe('idle')
    expect(nextPhase('idle', 'plugin-stop')).toBe('idle')
  })

  it('music：扩展起播抢走相位，其它事件里只有 music-stop 会回到 idle', () => {
    expect(nextPhase('music', 'plugin-start')).toBe('plugin')
    expect(nextPhase('music', 'music-stop')).toBe('idle')
    // 用户再按一次播放 / 换首：相位不变
    expect(nextPhase('music', 'music-start')).toBe('music')
    // 扩展听通知自己停了：音乐还在放，什么都不该变
    expect(nextPhase('music', 'plugin-stop')).toBe('music')
  })

  it('plugin：music-stop 必须被忽略（那是我们自己为它按的暂停）', () => {
    expect(nextPhase('plugin', 'music-stop')).toBe('plugin')
    expect(nextPhase('plugin', 'music-start')).toBe('music')
    expect(nextPhase('plugin', 'plugin-stop')).toBe('idle')
    expect(nextPhase('plugin', 'plugin-start')).toBe('plugin')
  })

  it('重复事件幂等：相位不会因为同一条事件连发两次而漂走', () => {
    for (const phase of PHASES) {
      for (const event of EVENTS) {
        const once = nextPhase(phase, event)
        expect(nextPhase(once, event)).toBe(once)
      }
    }
  })
})

describe('focusActions', () => {
  it('同相位不产生任何副作用（防重复提示 / 防来回抢的落点）', () => {
    for (const phase of PHASES) expect(focusActions(phase, phase)).toEqual([])
  })

  it('music → plugin 只有「停下音乐」，不再通知扩展（它已经在放了）', () => {
    expect(focusActions('music', 'plugin')).toEqual(['pause-music'])
  })

  it('idle → plugin 什么都不做：音乐本来就没在放，不能白弹一条「已暂停」', () => {
    expect(focusActions('idle', 'plugin')).toEqual([])
  })

  it('任何一方回到 music 都通知扩展让路', () => {
    expect(focusActions('idle', 'music')).toEqual(['notify-music'])
    expect(focusActions('plugin', 'music')).toEqual(['notify-music'])
  })

  it('回到 idle 通知扩展可以恢复', () => {
    expect(focusActions('music', 'idle')).toEqual(['notify-idle'])
    expect(focusActions('plugin', 'idle')).toEqual(['notify-idle'])
  })
})

describe('整条链路（事件序列）', () => {
  /** 把一次事件序列跑成最终相位与执行过的动作（编排层的行为等价物） */
  function run(events: FocusEvent[]): { phase: FocusPhase; actions: string[] } {
    let phase: FocusPhase = 'idle'
    const actions: string[] = []
    for (const event of events) {
      const next = nextPhase(phase, event)
      actions.push(...focusActions(phase, next))
      phase = next
    }
    return { phase, actions }
  }

  it('扩展起播挤停音乐：暂停只发生一次，随后那条 music-stop 不会把声音还回去', () => {
    // 音乐在放 → 扩展起播 → pause() 引发 music-stop
    const result = run(['music-start', 'plugin-start', 'music-stop'])
    expect(result.phase).toBe('plugin')
    expect(result.actions).toEqual(['notify-music', 'pause-music'])
  })

  it('用户手动重新播放：轮到扩展让路，且不会把音乐又停掉', () => {
    const result = run(['music-start', 'plugin-start', 'music-stop', 'music-start', 'plugin-stop'])
    expect(result.phase).toBe('music')
    expect(result.actions).toEqual([
      'notify-music',
      'pause-music',
      // 用户重新起播 → 通知扩展让路
      'notify-music'
      // 扩展听通知自己停了（plugin-stop）→ 空操作
    ])
  })

  it('音乐暂停后告诉扩展可以恢复；扩展再次起播又能抢回来', () => {
    const result = run(['music-start', 'music-stop', 'plugin-start'])
    expect(result.phase).toBe('plugin')
    expect(result.actions).toEqual(['notify-music', 'notify-idle'])
  })
})
