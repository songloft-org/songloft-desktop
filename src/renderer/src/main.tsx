import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App'
import { SubtitleApp } from './SubtitleApp'
import { loadClientVersion } from './lib/app-version'
import { windowRole } from './lib/window-role'
import { installCoverRescueSignals } from './state/cover-epoch'
import { installLocalFileIntake } from './state/useLocalFiles'
import { useAuth } from './state/useAuth'
import { useSettings } from './state/useSettings'

import './styles/theme.css'
import './styles/base.css'

/**
 * 渲染层唯一入口（主窗口与桌面歌词窗共用，只有 URL hash 不同）。
 *
 * 挂载前就要做完的三件事：
 *   1. 歌词窗打 `data-subtitle`（整窗浓度恒 1，它自己的透明度是背景那一层的事）；
 *      主窗口的迷你形态由 `?form=mini` 决定，形态标记在 App 里按 store 落；
 *   2. 掐掉「把文件拖进窗口就整页换成文件预览」这个浏览器行为
 *      （桌面应用里纯属破坏，拖到歌单是组件级 dragover 的事）；
 *   3. 掐掉 Chromium 自带右键菜单，统一由自绘菜单接管（输入框除外）。
 *
 * 主窗口额外装两条线（歌词窗不装：它不建会话）：
 *   · 会话引导 —— 读盘凭据 → 轻量校验 → 定 status/client。曲库等服务器页面
 *     靠 useAuth 判断能不能发请求；
 *   · 本地文件收件线 —— 双击关联 / 命令行 / 「打开文件」带来的路径取走即收
 *     （见 useLocalFiles）。这一步只收列表，不主动起播。
 * ★ 设置（useSettings.load）**歌词窗也要**：它的字号 / 两档颜色 / 背景透明度都来自设置。
 */
const container = document.getElementById('root')
if (!container) throw new Error('#root 不存在：index.html 被改坏了')

const role = windowRole()
const subtitle = role === 'subtitle'
if (subtitle) document.documentElement.dataset.subtitle = 'true'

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
  /*
   * 封面失败自愈的「环境好转」信号（见 state/cover-epoch）：窗口重新可见 / 获得焦点 /
   * 用户开始操作 / 登录成功 / 曲库刷新 —— 只让还停在失败态的封面再试一轮。
   * ★ 只主窗口装：歌词窗不显示封面；模块级调用一次即可（不随渲染重跑）。
   */
  installCoverRescueSignals()
  // 预热客户端版本号：插件 host.getInfo().version 要报真实版本，不能等第一次调用再取
  void loadClientVersion()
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

window.addEventListener('dragover', (event) => event.preventDefault())
window.addEventListener('drop', (event) => event.preventDefault())
window.addEventListener('contextmenu', (event) => {
  const target = event.target
  if (target instanceof HTMLElement && target.closest('input, textarea')) return
  event.preventDefault()
})

createRoot(container).render(<StrictMode>{subtitle ? <SubtitleApp /> : <App />}</StrictMode>)
