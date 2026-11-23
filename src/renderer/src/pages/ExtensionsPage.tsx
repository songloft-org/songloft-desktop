import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import {
  checkPluginUpdate,
  cleanupPluginStorage,
  getPluginKeepAlive,
  setPluginKeepAlive,
  uploadPlugin
} from '@/api/plugins'
import { ExtDetailModal } from '@/components/ExtDetailModal'
import { Icon } from '@/components/ui/Icon'
import { Tooltip } from '@/components/ui/Tooltip'
import { toExtView, toneStyle, type ExtView } from '@/lib/extension-view'
import { togglePlugin, uninstallPlugin } from '@/lib/plugin-actions'
import { requireClient } from '@/state/useAuth'
import { confirmDialog } from '@/state/useConfirm'
import { orderOfInstalled, useOrderedPlugins, usePlugins } from '@/state/usePlugins'
import { toast } from '@/state/useToasts'
import { useUi } from '@/state/useUi'

/**
 * 扩展管理（原型 ExtensionsManage 的 1:1 版式）。
 *
 * 一行 = 抓手 + 首字母头像 + 名称/徽标 + 描述次行 + 来源·作者·主页第三行 + 启用开关 + ⋯。
 * 点行开详情、整行可拖拽排序、右键出同一个菜单（fixed 在鼠标坐标）。
 * 页头右上角是扩展商店的唯一入口；工具栏左「喂进来的」（上传 / 全部更新），
 * 右「收尾用的」（刷新 / 清理残留 —— 破坏性动作殿后）。
 */
export function ExtensionsPage() {
  const plugins = useOrderedPlugins()
  const load = usePlugins((state) => state.load)
  const setOrder = usePlugins((state) => state.setOrder)
  const navigate = useUi((state) => state.navigate)

  const exts = plugins.map(toExtView)
  const enabledCount = exts.filter((ext) => ext.enabled).length

  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)
  const [openMenu, setOpenMenu] = useState<{
    id: string
    atMore?: boolean
    x: number
    y: number
  } | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [keepAlive, setKeepAlive] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const detail = exts.find((ext) => ext.id === detailId) ?? null

  // 常驻名单在服务端（/settings/plugin-keep-alive），不是插件自身字段
  useEffect(() => {
    void getPluginKeepAlive(requireClient())
      .then(setKeepAlive)
      .catch(() => setKeepAlive([]))
  }, [])

  // 右键菜单防出屏：渲染后量一次自身尺寸，越界就夹回来
  useLayoutEffect(() => {
    if (!openMenu || openMenu.atMore) return
    const el = menuRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const x = Math.max(8, Math.min(openMenu.x, window.innerWidth - rect.width - 8))
    const y = Math.max(8, Math.min(openMenu.y, window.innerHeight - rect.height - 8))
    if (x !== openMenu.x || y !== openMenu.y) setOpenMenu({ ...openMenu, x, y })
  }, [openMenu])

  useEffect(() => {
    if (!openMenu) return
    const close = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      setOpenMenu(null)
    }
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [openMenu])

  const dropAt = (to: number) => {
    const from = dragIdx
    setDragIdx(null)
    setOverIdx(null)
    if (from === null || from === to) return
    const next = [...plugins]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    void setOrder(orderOfInstalled(next))
  }

  const toggleKeepAlive = async (ext: ExtView) => {
    const next = keepAlive.includes(ext.entryPath)
      ? keepAlive.filter((entry) => entry !== ext.entryPath)
      : [...keepAlive, ext.entryPath]
    try {
      setKeepAlive(await setPluginKeepAlive(requireClient(), next))
      toast(
        next.includes(ext.entryPath)
          ? `「${ext.name}」已设为常驻运行`
          : `「${ext.name}」已取消常驻`,
        'success'
      )
    } catch (error) {
      toast('设置常驻失败', 'error', error instanceof Error ? error.message : undefined)
    }
  }

  const checkUpdate = async (ext: ExtView) => {
    try {
      const result = await checkPluginUpdate(requireClient(), ext.plugin.id)
      toast(
        result.hasUpdate
          ? `「${ext.name}」有新版本 v${result.remoteVersion}`
          : `「${ext.name}」已是最新`,
        result.hasUpdate ? 'info' : 'success'
      )
    } catch (error) {
      toast('检查更新失败', 'error', error instanceof Error ? error.message : undefined)
    }
  }

  const upload = async (file: File) => {
    setBusy(true)
    try {
      const result = await uploadPlugin(requireClient(), file)
      toast(
        result.results.length > 0 ? `已上传 ${result.results.length} 个插件` : '上传完成',
        'success'
      )
      await load()
    } catch (error) {
      toast('上传失败', 'error', error instanceof Error ? error.message : undefined)
    } finally {
      setBusy(false)
    }
  }

  const cleanup = useCallback(async () => {
    const ok = await confirmDialog({
      title: '清理卸载残留',
      message: '请确认是否清理已卸载扩展残留的数据？清理后无法恢复。',
      confirmLabel: '清理',
      danger: true
    })
    if (!ok) return
    try {
      const result = await cleanupPluginStorage(requireClient())
      toast(result.message || '已清理卸载残留', 'success')
    } catch (error) {
      toast('清理失败', 'error', error instanceof Error ? error.message : undefined)
    }
  }, [])

  return (
    <div className="flex flex-1 flex-col gap-3 pb-2.5 pt-3">
      <div className="flex flex-none items-start justify-between gap-3">
        <div>
          <div className="text-[16px] font-bold tracking-[.2px] text-ink">扩展管理</div>
          <div className="mt-0.5 text-[11px] text-ink-3">
            {exts.length > 0
              ? `${exts.length} 个已安装 · ${enabledCount} 个启用中 · 拖动可调整顺序`
              : '还没有安装扩展'}
          </div>
        </div>
        <button
          className="ext-btn primary"
          onClick={() => navigate({ name: 'extensions', pane: 'store' })}
        >
          <Icon name="i-store" />
          扩展商店
        </button>
      </div>

      <div className="flex flex-none items-center gap-1.5">
        <button className="ext-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Icon name="i-upload" />
          {busy ? '正在上传…' : '上传插件'}
        </button>
        <Tooltip content="没有可用的更新">
          <button className="ext-btn" disabled>
            <Icon name="i-refresh" />
            全部更新
          </button>
        </Tooltip>
        <span className="flex-1" />
        <Tooltip content="重新读取已安装列表">
          <button className="ext-btn" onClick={() => void load()}>
            <Icon name="i-refresh" />
            刷新
          </button>
        </Tooltip>
        <Tooltip content="移除已卸载扩展遗留的数据">
          <button className="ext-btn" onClick={() => void cleanup()}>
            <Icon name="i-trash" />
            清理卸载残留
          </button>
        </Tooltip>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".zip"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void upload(file)
          }}
        />
      </div>

      {exts.length === 0 ? (
        <div className="text-ink-3 flex flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <Icon name="i-puzzle" className="h-6 w-6 text-ink-3" />
          <div className="text-[11.5px]">还没有安装扩展</div>
          <div className="text-[10.5px]">右上角「扩展商店」里能直接装，也可以上传本地插件包</div>
        </div>
      ) : (
        <div className="ext-list flex-1">
          {exts.map((ext, index) => (
            <div
              key={ext.id}
              className={`ext-row${dragIdx === index ? ' dragging' : ''}${
                overIdx === index && dragIdx !== null && dragIdx !== index ? ' over' : ''
              }`}
              draggable
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('button, a, .ext-menu')) return
                setDetailId(ext.id)
              }}
              onDragStart={() => setDragIdx(index)}
              onDragOver={(event) => {
                event.preventDefault()
                setOverIdx(index)
              }}
              onDrop={(event) => {
                event.preventDefault()
                dropAt(index)
              }}
              onDragEnd={() => {
                setDragIdx(null)
                setOverIdx(null)
              }}
              onContextMenu={(event) => {
                event.preventDefault()
                if ((event.target as HTMLElement).closest('.ext-menu')) return
                setOpenMenu({ id: ext.id, x: event.clientX, y: event.clientY })
              }}
            >
              <Icon name="i-grip" className="ext-grip" />
              <span className="ext-av" style={toneStyle(ext.hue)}>
                {ext.name.slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <Tooltip content={`${ext.name} · ${ext.entryPath}`}>
                    <span className="ext-name">{ext.name}</span>
                  </Tooltip>
                  <span className="ext-badge">v{ext.version}</span>
                  {ext.plugin.renderEngine ? (
                    <Tooltip content={`渲染引擎 ${ext.plugin.renderEngine}`}>
                      <span className="ext-badge">{ext.plugin.renderEngine}</span>
                    </Tooltip>
                  ) : null}
                  {ext.permissions.length > 0 ? (
                    <span className="ext-badge perm" onClick={() => setDetailId(ext.id)}>
                      权限 {ext.permissions.length}
                    </span>
                  ) : null}
                  {ext.status === 'error' ? (
                    <Tooltip content="入口暂不可用，正在自动重试">
                      <span className="ext-badge warn">运行异常</span>
                    </Tooltip>
                  ) : null}
                  {keepAlive.includes(ext.entryPath) ? (
                    <span className="ext-badge accent">常驻</span>
                  ) : null}
                </div>
                <div className="ext-meta">{ext.plugin.description || '这个扩展没有写描述。'}</div>
                <div className="ext-meta">
                  {(() => {
                    const meta = [ext.plugin.author].filter(Boolean).join(' · ')
                    return (
                      <>
                        {meta ? <span className="dim">{meta}</span> : null}
                        {ext.plugin.homepage ? (
                          <>
                            {meta ? <span className="dim"> · </span> : null}
                            <Tooltip content={ext.plugin.homepage}>
                              <a
                                className="link"
                                href={ext.plugin.homepage}
                                target="_blank"
                                rel="noreferrer"
                              >
                                主页 ↗
                              </a>
                            </Tooltip>
                          </>
                        ) : null}
                      </>
                    )
                  })()}
                </div>
              </div>

              <button
                className={`switch${ext.enabled ? ' on' : ''}`}
                aria-label={`启用 ${ext.name}`}
                aria-pressed={ext.enabled}
                onClick={() => togglePlugin(ext.plugin, !ext.enabled)}
              />
              <Tooltip content="更多操作">
                <button
                  className={`ext-icobtn ext-more${openMenu?.id === ext.id && openMenu.atMore ? ' on' : ''}`}
                  aria-expanded={openMenu?.id === ext.id && openMenu.atMore}
                  onClick={() =>
                    setOpenMenu(
                      openMenu?.id === ext.id && openMenu.atMore
                        ? null
                        : { id: ext.id, atMore: true, x: 0, y: 0 }
                    )
                  }
                >
                  <Icon name="i-more" />
                </button>
              </Tooltip>

              {openMenu?.id === ext.id ? (
                <div
                  ref={openMenu.atMore ? undefined : menuRef}
                  className="ext-menu"
                  style={
                    openMenu.atMore
                      ? undefined
                      : { position: 'fixed', left: openMenu.x, top: openMenu.y, right: 'auto' }
                  }
                >
                  <button onClick={() => void toggleKeepAlive(ext)}>
                    <Icon name="i-pin" />
                    常驻运行
                    {keepAlive.includes(ext.entryPath) ? (
                      <Icon name="i-check" className="chk" />
                    ) : null}
                  </button>
                  <div className="sep" />
                  <button
                    onClick={() => {
                      setOpenMenu(null)
                      setDetailId(ext.id)
                    }}
                  >
                    <Icon name="i-info" />
                    详情
                  </button>
                  <button
                    onClick={() => {
                      setOpenMenu(null)
                      void checkUpdate(ext)
                    }}
                  >
                    <Icon name="i-refresh" />
                    检查更新
                  </button>
                  <button
                    className="danger"
                    onClick={() => {
                      setOpenMenu(null)
                      void uninstallPlugin(ext.plugin)
                    }}
                  >
                    <Icon name="i-trash" />
                    卸载
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {detail ? <ExtDetailModal plugin={detail.plugin} onClose={() => setDetailId(null)} /> : null}
    </div>
  )
}
