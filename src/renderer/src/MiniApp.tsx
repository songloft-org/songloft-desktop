import { useEffect, useState } from 'react'

import { MINI_PANEL_DEFAULT_HEIGHT } from '@shared/ipc'
import { MiniBar } from './components/MiniPlayer'
import { QueuePanel, type QueueRow } from './components/QueuePanel'
import { useSettings } from './state/useSettings'

/**
 * 迷你窗的根（`#mini` / `#mini-host` 两个 hash 都挂它）。
 *
 * ★ 版式照原型 s-mini 的「方案 A」：迷你条在上、队列浮层向下展开、与条同宽，
 *   标题栏在浮层底部、列表内部滚动（mq-stage 结构，类串见本文件的 MQ_STAGE）。
 * ★ 主进程按 `mini.resize` 报上来的尺寸摆窗口，`mini.ready()` 之后才显示 ——
 *   展开/收起都走同一句 resize，窗口只会向下长，位置不动。
 * ★ 这一轮状态仍是 mock；接 API 时把文案换成快照里的真实曲目即可，版式不用动。
 */
export function MiniApp() {
  const [queueOpen, setQueueOpen] = useState(false)

  // 迷你窗也要读盘并订阅别的窗口改出来的外观设置，否则换肤/透明度这里不跟着变
  useEffect(() => {
    void useSettings
      .getState()
      .load()
      .catch(() => undefined)
    const off = window.songloft.on.settingsChanged((app) => useSettings.getState().apply(app))
    return off
  }, [])

  const rows: QueueRow[] = [
    { idx: '01', tt: '夜航星', dur: '4:32' },
    { idx: '02', tt: '十七岁的雨季', dur: '5:14' },
    { idx: '03', tt: '山海', dur: '4:41' },
    { idx: '', tt: '夜空中最亮的星', dur: '4:12', cur: true },
    { idx: '05', tt: '千千阙歌', dur: '4:59' },
    { idx: '06', tt: '海阔天空', dur: '5:26' },
    { idx: '07', tt: '今年夏天', dur: '4:58' }
  ]

  const toggleQueue = () => {
    const next = !queueOpen
    setQueueOpen(next)
    void window.songloft.mini.resize({
      expanded: next,
      panelHeight: MINI_PANEL_DEFAULT_HEIGHT,
      menu: false
    })
  }

  return (
    <div className="mq-stage flex w-[300px] flex-col gap-1.5">
      <MiniBar
        initialPlaying={false}
        queueOn={queueOpen}
        songTitle="夜航星"
        songArtist="不才"
        curTime="1:24"
        totalTime="4:32"
        onRestore={() => void window.songloft.mini.setOpen(false)}
        onQueue={toggleQueue}
      />
      {queueOpen ? <QueuePanel rows={rows} onClose={toggleQueue} /> : null}
    </div>
  )
}
