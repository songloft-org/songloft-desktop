/**
 * 托盘：显示/隐藏、播放控制、退出。
 *
 * ⚠️ GNOME 原生没有托盘（需要 AppIndicator 扩展）。托盘创建失败**不应该**影响主功能，
 * 所以整体包在 try/catch 里，失败只记一行日志。
 */

import { execFile } from 'node:child_process'

import { Menu, Tray, app, nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import type { MediaCommand, TraySnapshot } from '@shared/ipc'

let tray: Tray | null = null

/**
 * 这个环境里托盘图标**真的画得出来吗**。
 *
 * ★ 为什么不能拿 `tray !== null` 当判据：Electron 在 Linux 上 `new Tray()` 只是往 DBus
 *   注册一个 StatusNotifierItem —— GNOME 没装 AppIndicator 扩展时注册照样成功（不抛错），
 *   只是图标永远不显示。判据必须是「org.kde.StatusNotifierWatcher 有没有 owner」：
 *   那是桌面 shell 接收托盘图标的入口，GNOME 要靠 AppIndicator 扩展提供。
 * ★ 非 Linux（Windows / macOS）托盘总是可用；Linux 检测是异步的，完成之前一律按
 *   「不可用」算 —— 启动瞬间就点关闭的那一下会直接退出，这是更安全的落点。
 */
let traySupported = process.platform !== 'linux'

export function isTraySupported(): boolean {
  return traySupported
}

/** 只在 Linux 跑一次（app ready 后调用）：探测结果进 `traySupported`，失败按不可用计 */
export function detectTraySupport(): void {
  if (process.platform !== 'linux') return
  execFile(
    'dbus-send',
    [
      '--session',
      '--print-reply',
      '--dest=org.freedesktop.DBus',
      '/org/freedesktop/DBus',
      'org.freedesktop.DBus.NameHasOwner',
      'string:org.kde.StatusNotifierWatcher'
    ],
    { timeout: 3000 },
    (error, stdout) => {
      traySupported = !error && stdout.includes('boolean true')
      if (!traySupported) {
        console.warn(
          '[tray] 本环境没有 StatusNotifierWatcher（GNOME 缺 AppIndicator 扩展？），托盘图标画不出来' +
            '—— closeToTray 失效：关窗即退出，不再藏出找不到的幽灵进程'
        )
      }
    }
  )
}

/**
 * 组装托盘图（带 1x / 2x 两档表现）。
 *
 * 小尺寸用专用简化图形 build/tray-22.png（22px）+ tray-44.png（2x 档），由
 * `pnpm run icons` 从 build/tray.svg 渲染 —— 完整 app 图缩到 22px 是一团浆糊
 * （音符变色噪点、内部音条消失），必须用专为小尺寸画的版本。
 *
 * 打包态：extraResources 把这两份落在 process.resourcesPath/；
 * 开发态：读仓库 build/。两份都缺（没跑过 icons 的全新 clone）才退回
 * 1024 母版 resize —— 能显示但糊，只为「托盘别静默消失」。
 */
function buildTrayImage(): Electron.NativeImage | null {
  const loadPng = (path: string): Electron.NativeImage | null => {
    if (!path || !existsSync(path)) return null
    const image = nativeImage.createFromPath(path)
    return image.isEmpty() ? null : image
  }

  const base =
    process.resourcesPath && existsSync(join(process.resourcesPath, 'tray-22.png'))
      ? process.resourcesPath
      : join(app.getAppPath(), 'build')

  const one = loadPng(join(base, 'tray-22.png'))
  if (!one) {
    for (const path of [
      join(app.getAppPath(), 'build', 'icon-source.png'),
      join(process.resourcesPath ?? '', 'tray.png')
    ]) {
      const master = loadPng(path)
      if (master) return master.resize({ width: 22, height: 22 })
    }
    return null
  }

  const icon = nativeImage.createEmpty()
  icon.addRepresentation({ scaleFactor: 1, buffer: one.toPNG() })
  const two = loadPng(join(base, 'tray-44.png'))
  if (two) icon.addRepresentation({ scaleFactor: 2, buffer: two.toPNG() })
  return icon
}

export interface TrayDeps {
  /** 播放控制（播放/暂停、上一首、下一首、收藏）：由调用方转给主窗口 */
  onCommand: (command: MediaCommand) => void
  /**
   * 托盘图标的左键 'click'。单击不做事，**双击激活**主窗口；这里只负责把 'click'
   * 转给调用方 —— 双击的判定有两条路：Linux（AppIndicator）不发 'double-click'，
   * 两次点击靠调用方计时判定；Windows / macOS 双击的第二击是原生 'double-click'
   * 事件，走 onDoubleClick。
   * 收起主窗口走 windowItem 那一项。
   */
  onActivate: () => void
  /**
   * Electron 原生 'double-click' 事件（Windows / macOS 会发；Linux AppIndicator
   * 不发它，注册了也没副作用）。Windows 上双击的第二击被系统识别成 double-click
   * 而不是第二次 click，只数 click 会把整个双击漏掉（issue #28）——收到它直接按
   * 双击处理。
   */
  onDoubleClick: () => void
  /**
   * 「显示 / 隐藏……」那一项。返回 null 就整项不出现。
   *
   * 由调用方给而不是在这里读窗口：标签要在每次推送播放状态时重建，
   * 所以菜单每次读到的都是此刻的可见性。双击文件起的那一趟也有主窗口，这一项始终存在。
   */
  windowItem: () => { label: string; click: () => void } | null
  onQuit: () => void
}

export function createTray(deps: TrayDeps): Tray | null {
  try {
    const image = buildTrayImage()
    if (!image) {
      console.warn(
        '[tray] 找不到托盘图标（build/tray-22.png 与 icon-source.png 都缺失？），跳过托盘'
      )
      return null
    }
    tray = new Tray(image)
    tray.setToolTip('Songloft Desktop')
    render(deps, { title: null, artist: null, playing: false, favorite: false })
    tray.on('click', () => deps.onActivate())
    // Windows / macOS 的双击第二击走这条（Linux 不发，见 onDoubleClick 注释）
    tray.on('double-click', () => deps.onDoubleClick())
    return tray
  } catch (error) {
    console.warn('[tray] 创建失败（GNOME 下需要 AppIndicator 扩展），继续运行', error)
    return null
  }
}

/*
 * 最近一次喂给菜单的状态：菜单是**每次推送播放状态时**重建的，但窗口显隐不经过那条推送 ——
 * 「显示 / 隐藏主窗口」那一项的文案要跟着窗口走，就得在窗口显隐后按这份旧状态重渲染一遍。
 */
let lastDeps: TrayDeps | null = null
let lastSnapshot: TraySnapshot = { title: null, artist: null, playing: false, favorite: false }

/** 窗口显隐后调：按最近一次播放状态重建菜单（label 是此刻的可见性，其余不变） */
export function refreshTray(): void {
  if (tray && lastDeps) render(lastDeps, lastSnapshot)
}

export function render(deps: TrayDeps, snapshot: TraySnapshot): void {
  lastDeps = deps
  lastSnapshot = snapshot
  if (!tray) return
  const label = snapshot.title
    ? `${snapshot.playing ? '▶' : '⏸'} ${snapshot.title}${snapshot.artist ? ` — ${snapshot.artist}` : ''}`
    : 'Songloft Desktop'
  tray.setToolTip(label)

  const items: Electron.MenuItemConstructorOptions[] = [
    {
      label: snapshot.title ? `${snapshot.title}` : '未在播放',
      enabled: false
    },
    { type: 'separator' },
    {
      label: snapshot.playing ? '暂停' : '播放',
      click: () => deps.onCommand({ kind: 'play-pause' })
    },
    { label: '上一首', click: () => deps.onCommand({ kind: 'previous' }) },
    { label: '下一首', click: () => deps.onCommand({ kind: 'next' }) },
    { type: 'separator' },
    {
      label: snapshot.favorite ? '取消收藏' : '收藏',
      click: () => deps.onCommand({ kind: 'toggle-favorite' })
    }
  ]

  const windowItem = deps.windowItem()
  if (windowItem) {
    items.push({ label: windowItem.label, click: windowItem.click }, { type: 'separator' })
  }

  items.push({ label: '退出', click: () => deps.onQuit() })
  tray.setContextMenu(Menu.buildFromTemplate(items))
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}
