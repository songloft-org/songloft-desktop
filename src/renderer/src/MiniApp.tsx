import { useEffect } from 'react'

import { MiniBar } from './components/MiniPlayer'

/**
 * 迷你窗的根（`#mini` / `#mini-host` 两个 hash 都挂它）。
 *
 * ★ 这一版是原型的 1:1 移植：整窗只有一条 300×48 的迷你条，
 *   歌名 / 歌手 / 时间都还是原型的 mock 文案。
 * ★ 主进程按 `mini.resize` 报上来的尺寸摆窗口，`mini.ready()` 之后才显示 ——
 *   这两步与真实逻辑同一条口径，换成真实播放状态时不用动这里。
 */
export function MiniApp() {
  useEffect(() => {
    void window.songloft.mini
      .resize({ expanded: false, panelHeight: 0, menu: false })
      .then(() => window.songloft.mini.ready())
  }, [])

  return (
    <div className="mini-root">
      <MiniBar
        initialPlaying={false}
        queueOn={false}
        songTitle="夜航星"
        songArtist="不才"
        curTime="1:24"
        totalTime="4:32"
        onRestore={() => void window.songloft.mini.setOpen(false)}
      />
    </div>
  )
}
