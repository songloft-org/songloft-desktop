/**
 * 播放核心：起播、暂停/继续、队列、歌词（满窗）、迷你形态。
 *
 * 几条来自历史的教训：
 *   · 双击列表行**只**起播，不会顺带开面板（面板是显式开关）——所以队列/歌词各自单独点开；
 *   · 满窗是一个覆盖层（.bigscreen），它复用同一份 usePlayer 状态：断言「歌名一致」比
 *     「大屏画出来了」更能挡住「复制了一份状态」；
 *   · 迷你形态与主界面是**同一个窗口**（.form-main / .form-mini），不是第二个 CDP target。
 *
 * mock 的 /media/* 是一段 30 秒静音 WAV，<audio> 真的能 load/play —— 暂停/继续的图标
 * 变化是真实播放状态，不是本地开关。
 */

import { atLeast, containsAll, exactly, hasText, matches } from '../lib/assert.mjs'
import { OPEN_LIBRARY } from './_prelude.mjs'

export default {
  id: '60-playback',
  title: '播放 / 队列 / 歌词 / 迷你',
  reset: 'reload',
  steps: [
    {
      id: 'library',
      title: '进入曲库（列表视图基线）',
      run: OPEN_LIBRARY,
      expect: { rows: atLeast(20) }
    },
    {
      id: 'start',
      title: '双击第一行起播',
      run: "window.__t.dbl('.lt-row', 0)",
      timeoutMs: 12000,
      expect: {
        playerTitle: hasText(),
        playIcon: matches(/i-pause/),
        pane: exactly('library')
      }
    },
    {
      id: 'pause',
      title: '点播放键 → 暂停（图标变 play）',
      run: "window.__t.click('.playbar .play-main')",
      expect: { playIcon: matches(/i-play/) }
    },
    {
      id: 'resume',
      title: '再点一次 → 继续（图标变 pause）',
      run: "window.__t.click('.playbar .play-main')",
      expect: { playIcon: matches(/i-pause/) }
    },
    {
      id: 'queue-open',
      title: '打开播放队列',
      run: "window.__t.click('.playbar .queue-btn')",
      expect: {
        queueItems: atLeast(20),
        queueCurrent: exactly(1)
      },
      probe: "window.__t.innerTextOf('.mq-panel .mq-head')",
      /* 队列头：「播放队列」+「N 首」+ 收起钮 */
    },
    {
      id: 'queue-head',
      title: '队列头写明「播放队列」与首数',
      probe: "window.__t.innerTextOf('.mq-panel .mq-head')",
      expect: { probe: containsAll('播放队列', '首') }
    },
    {
      id: 'queue-close',
      title: '再点队列键收起',
      run: "window.__t.click('.playbar .queue-btn')",
      expect: { queueItems: exactly(0) }
    },
    {
      id: 'big-open',
      title: '点底栏封面进满窗（歌词 10 行）',
      run: "window.__t.click('.playbar .thumb')",
      timeoutMs: 12000,
      expect: {
        big: exactly(1),
        lyrics: exactly(10),
        playerTitle: hasText()
      }
    },
    {
      id: 'big-esc',
      title: 'Esc 收起满窗',
      run: "window.__t.key('Escape')",
      expect: { big: exactly(0), lyrics: exactly(0) }
    },
    {
      id: 'mini-enter',
      title: '切迷你形态（同一窗口，九颗控制键）',
      run: "window.__t.clickIcon('i-pip')",
      expect: {
        winForm: exactly('mini'),
        miniControls: exactly(9),
        miniTitle: hasText()
      }
    },
    {
      id: 'mini-queue-open',
      title: '迷你条展开队列（内联在条下）',
      run: "window.__t.click('.form-mini .m-h button:last-child')",
      expect: { miniQueue: exactly(1) }
    },
    {
      id: 'mini-queue-close',
      title: '再点一次收起',
      run: "window.__t.click('.form-mini .m-h button:last-child')",
      expect: { miniQueue: exactly(0) }
    },
    {
      id: 'mini-restore',
      title: '还原主形态',
      run: "window.__t.click('.form-mini .m-win-actions button')",
      expect: { winForm: exactly('main'), miniControls: exactly(0) }
    }
  ]
}
