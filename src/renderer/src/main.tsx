import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from './App'
import { MiniApp } from './MiniApp'
import { isMiniWindow } from './lib/window-role'

import './styles/theme.css'
import './styles/base.css'

/**
 * 渲染层唯一入口（主窗口与迷你窗共用，只有 URL hash 不同）。
 *
 * 挂载前就要做完的三件事：
 *   1. `data-mini` 标记 —— 迷你窗的整窗浓度与布局基准，第一帧就该对；
 *   2. 掐掉「把文件拖进窗口就整页换成文件预览」这个浏览器行为
 *      （桌面应用里纯属破坏，拖到歌单是组件级 dragover 的事）；
 *   3. 掐掉 Chromium 自带右键菜单，统一由自绘菜单接管（输入框除外）。
 */
const container = document.getElementById('root')
if (!container) throw new Error('#root 不存在：index.html 被改坏了')

const mini = isMiniWindow()
if (mini) document.documentElement.dataset.mini = 'true'

window.addEventListener('dragover', (event) => event.preventDefault())
window.addEventListener('drop', (event) => event.preventDefault())
window.addEventListener('contextmenu', (event) => {
  const target = event.target
  if (target instanceof HTMLElement && target.closest('input, textarea')) return
  event.preventDefault()
})

createRoot(container).render(<StrictMode>{mini ? <MiniApp /> : <App />}</StrictMode>)
