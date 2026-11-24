import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App'
import { MiniApp } from './MiniApp'
import { SubtitleApp } from './SubtitleApp'
import { isMiniWindow, windowRole } from './lib/window-role'
import { installLocalFileIntake } from './state/useLocalFiles'
import { useAuth } from './state/useAuth'
import { useSettings } from './state/useSettings'

import './styles/theme.css'
import './styles/base.css'

/**
 * 渲染层唯一入口（主窗口 / 迷你窗 / 桌面歌词窗共用，只有 URL hash 不同）。
 *
 * 挂载前就要做完的三件事：
 *   1. `data-mini` 标记 —— 迷你窗的整窗浓度与布局基准，第一帧就该对；
 *      歌词窗是 `data-subtitle`（整窗浓度恒 1，它自己的透明度是背景那一层的事）；
 *   2. 掐掉「把文件拖进窗口就整页换成文件预览」这个浏览器行为
 *      （桌面应用里纯属破坏，拖到歌单是组件级 dragover 的事）；
 *   3. 掐掉 Chromium 自带右键菜单，统一由自绘菜单接管（输入框除外）。
 *
 * 主窗口额外装两条线（迷你窗与歌词窗不装：前者走 local-session 那套，后者不建会话）：
 *   · 会话引导 —— 读盘凭据 → 轻量校验 → 定 status/client。曲库等服务器页面
 *     靠 useAuth 判断能不能发请求；
 *   · 本地文件收件线 —— 双击关联 / 命令行 / 「打开文件」带来的路径取走即收
 *     （见 useLocalFiles）。这一步只收列表，不主动起播。
 * ★ 设置（useSettings.load）**歌词窗也要**：它的字号 / 两档颜色 / 背景透明度都来自设置。
 */
const container = document.getElementById('root')
if (!container) throw new Error('#root 不存在：index.html 被改坏了')

const role = windowRole()
const mini = isMiniWindow()
const subtitle = role === 'subtitle'
if (mini) document.documentElement.dataset.mini = 'true'
if (subtitle) document.documentElement.dataset.subtitle = 'true'

if (!mini) {
  if (!subtitle) {
    void useAuth
      .getState()
      .bootstrap()
      .catch((error: unknown) => {
        console.warn('[auth] 会话引导失败，按未登录处理', error)
        // status 卡在 booting 会连累播放核心的启动编排（App.tsx 的 authReady 闸），
        // 必须落一个终态 —— 引导失败就是没会话。
        useAuth.setState({ status: 'unauthenticated' })
      })
    installLocalFileIntake()
  }
  // 应用设置（含最近播放 recentSongIds / 歌词偏好）：曲库、播放核心与歌词窗都读它。
  // ★ 失败也要把 loaded 放行 —— 播放核心的启动编排等这条线（App.tsx 的
  //   settingsReady 闸），读不到就按 DEFAULT_SETTINGS 走，不能永远卡住。
  void useSettings
    .getState()
    .load()
    .catch((error: unknown) => {
      console.warn('[settings] 读取失败，暂用默认配置', error)
      useSettings.setState({ loaded: true })
    })
}

window.addEventListener('dragover', (event) => event.preventDefault())
window.addEventListener('drop', (event) => event.preventDefault())
window.addEventListener('contextmenu', (event) => {
  const target = event.target
  if (target instanceof HTMLElement && target.closest('input, textarea')) return
  event.preventDefault()
})

createRoot(container).render(
  // ★ subtitle 必须排在 mini 前面判：分流一旦按「非主窗就是迷你窗」的口径误伤
  //   歌词窗，这里 MiniApp 会抢在 SubtitleApp 前面渲染（见 lib/window-role 的教训注）。
  <StrictMode>{subtitle ? <SubtitleApp /> : mini ? <MiniApp /> : <App />}</StrictMode>
)
