/**
 * 简繁折算表（shared/s2t.ts）的单测。
 *
 * ★ 这张表是**脚本离线生成**的（OpenCC s2t 的单字 1:1 部分 + 几组等价字），
 *   手改必然漂移 —— 所以这里钉住几组「真出过问题」的用例：
 *   · 港台曲库的繁体元数据（揮著翅膀的女孩 / 容祖兒）要与简体查询对得上；
 *   · LRCLIB 收录的繁体歌名（一千零一個願望）要与简体查询对得上；
 *   · 单字层不处理的歧义字（着/著、裡/裏、台/臺）要折到同一形态。
 */

import { describe, expect, it } from 'vitest'

import { foldScript } from './s2t'

describe('foldScript', () => {
  it('简体折成繁体（公共歌词库 / 港台曲库收录的那一侧）', () => {
    expect(foldScript('一千零一个愿望')).toBe('一千零一個願望')
    expect(foldScript('谁怕谁')).toBe('誰怕誰')
    expect(foldScript('挥')).toBe('揮')
    expect(foldScript('爱')).toBe('愛')
    expect(foldScript('儿')).toBe('兒')
    expect(foldScript('伦')).toBe('倫')
  })

  it('繁体里没有歧义字的原样保留', () => {
    expect(foldScript('一千零一個願望')).toBe('一千零一個願望')
  })

  it('歧义字一律归一到简体形（繁体侧的「著」也归到「着」）', () => {
    expect(foldScript('揮著翅膀的女孩')).toBe('揮着翅膀的女孩')
    expect(foldScript('揮著翅膀的女孩')).toBe(foldScript('挥着翅膀的女孩'))
  })

  it('歧义字折到同一形态（单字层不处理的那几组）', () => {
    // 着/著：简体查询「挥着」与繁体结果「揮著」必须能对上
    expect(foldScript('挥着翅膀的女孩')).toBe(foldScript('揮著翅膀的女孩'))
    expect(foldScript('裡')).toBe(foldScript('裏'))
    expect(foldScript('臺')).toBe(foldScript('台'))
  })

  it('西文与数字不受影响', () => {
    expect(foldScript('Bones (Live) 2003')).toBe('Bones (Live) 2003')
  })
})
