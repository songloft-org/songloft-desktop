import { useEffect } from 'react'

import type { MiniWindowLayout } from '@shared/ipc'
import { MiniPlayer } from './components/MiniPlayer'
import { windowRole } from './lib/window-role'
import { installLocalSession } from './state/local-session'
import { installMiniBridge } from './state/remotePlayer'
import { selectPanelHeight, useMiniView } from './state/useMiniView'
import { useSettings } from './state/useSettings'

/**
 * 迷你窗的根（`#mini` 与 `#mini-host` 两个窗口都挂它）。
 *
 * 它与 App 是**两棵互不相干的界面树**：这里没有路由、没有侧栏、没有曲库，也没有会话 ——
 * 整窗只有一条播放条（外加它下面那块可展开的歌词 / 队列面板）。
 *
 * ★ 同一个组件担着**两种身份**：
 *   · `#mini`      —— 跟随者：主窗口持着播放，这里只是镜像 + 遥控；
 *   · `#mini-host` —— 宿主（本地文件会话）：这里**就是**播放器，起播与媒体控件由
 *                     `installLocalSession` 一并接上。
 * ★ 迷你窗**不建会话**：不 bootstrap、不碰凭据、不发业务请求。两个渲染层各持一个
 *   ApiClient 会在刷新令牌轮换时互相踢下线，而「莫名其妙要求重新登录」是最难查的一类故障。
 */
export function MiniApp() {
  const host = windowRole() === 'mini-host'
  const panel = useMiniView((state) => state.panel)
  const panelHeight = useMiniView(selectPanelHeight)

  /*
   * ★ 这里**不用** App 那种一次性守卫：StrictMode 会「挂上 → 卸下 → 再挂上」，
   *   守卫会让第二次挂载直接 return —— 第一次装好的订阅被那次卸下拆掉后再也没人装回来
   *   （表现是迷你窗一片空白，状态永远推不进来）。
   */
  useEffect(() => {
    const offSettings = window.songloft.on.settingsChanged((next) => {
      useSettings.getState().apply(next)
    })
    /* 跟随者订阅主窗口推来的状态；宿主不订阅任何东西（它自己就是那份状态） */
    const offBridge = host ? null : installMiniBridge()
    let disposeSession: (() => void) | null = null
    let alive = true

    void (async () => {
      try {
        await useSettings.getState().load()
        // 两块面板各自一份高度，一次铺进去；之后切面板用的就是各自那一份
        const { settings } = useSettings.getState()
        useMiniView.getState().applyHeights({
          lyrics: settings.miniLyricsPanelHeight,
          queue: settings.miniQueuePanelHeight
        })
      } finally {
        /*
         * ★ 必须在 finally 里：读设置失败时若跳过这一段，窗口会永远停在「隐藏」上 ——
         *   用户点开迷你播放器，什么都没出现，也无从判断是哪一步断了。宁可带默认设置露面。
         * ★ alive 那道判断同样必要：这个 effect 可能已经被卸下（严格模式两轮 / 窗口正在关）。
         */
        if (alive) {
          // 宿主：设置到位了再接播放（primeAudio 与起播都读设置）
          if (host) disposeSession = installLocalSession()
          // ★ 先报尺寸、再 ready：ready 才会让主进程显示窗口
          await window.songloft.mini.resize(currentLayout())
          await window.songloft.mini.ready()
        }
      }
    })()

    return () => {
      alive = false
      offSettings()
      offBridge?.()
      disposeSession?.()
    }
  }, [host])

  // 布局一变就报：三个量必须**一起**报，分两次会让主进程先摆出一个中间尺寸（看得见）
  useEffect(() => {
    void window.songloft.mini.resize({ expanded: panel !== null, panelHeight, menu: false })
  }, [panel, panelHeight])

  return <MiniPlayer />
}

/** 此刻的布局（ready 之前要提前用一次，与上面那条 effect 同一份口径） */
function currentLayout(): MiniWindowLayout {
  const view = useMiniView.getState()
  return {
    expanded: view.panel !== null,
    panelHeight: selectPanelHeight(view),
    menu: false
  }
}
