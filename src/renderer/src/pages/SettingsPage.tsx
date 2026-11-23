import { useCallback, useState } from 'react'

import type { PlayMode } from '@shared/types'
import { getCacheStats, getLibraryStats, getMusicPath, startScan } from '@/api/endpoints'
import { useAsync } from '@/hooks/useAsync'
import { formatBytes, formatDurationLong } from '@/lib/format'
import { requireClient, useAuth } from '@/state/useAuth'
import { useClientUpdate } from '@/state/useClientUpdate'
import { useLibrary } from '@/state/useLibrary'
import { usePlayer } from '@/state/usePlayer'
import { useSettings } from '@/state/useSettings'
import { toast } from '@/state/useToasts'
import { useUi, type SettingsSection } from '@/state/useUi'
import { Icon } from '@/components/ui/Icon'
import { flashTip } from '@/components/ui/Tooltip'

/** 与原型 SettingsPanel 的 NAV 一致：常规 / 播放 / 音乐库 / 缓存 / 网络 / 快捷键 / 关于 */
const SECTIONS: { id: SettingsSection; label: string; icon: string }[] = [
  { id: 'general', label: '常规', icon: 'i-gear' },
  { id: 'play', label: '播放', icon: 'i-play' },
  { id: 'library', label: '音乐库', icon: 'i-library' },
  { id: 'cache', label: '缓存', icon: 'i-db' },
  { id: 'network', label: '网络', icon: 'i-wifi' },
  { id: 'shortcuts', label: '快捷键', icon: 'i-keyboard' },
  { id: 'about', label: '关于', icon: 'i-compass' }
]

const PLAY_MODES: { id: PlayMode; label: string }[] = [
  { id: 'loop', label: '列表循环' },
  { id: 'single', label: '单曲循环' },
  { id: 'random', label: '随机播放' }
]

function Row({
  label,
  hint,
  children
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="set-row flex items-center justify-between gap-4 border-b border-solid border-line py-2.5 last:border-b-0">
      <div className="min-w-0">
        <div className="text-[11px] font-medium text-ink">{label}</div>
        {hint ? <div className="mt-0.5 text-[9.5px] leading-[1.55] text-ink-3">{hint}</div> : null}
      </div>
      <div className="flex flex-none items-center gap-1.5">{children}</div>
    </div>
  )
}

const INPUT =
  'h-7 rounded-md border border-solid border-line bg-surface px-2 text-[10.5px] text-ink outline-none focus:border-accent'

/**
 * 设置：单页长滚动 + 左侧锚点导航（设计稿口径，不再是切页 Tab）。
 *
 * ★ 免登录时把「曲库 / 缓存（服务端那半）/ 网络 / 账号」收掉 —— 那些项对一台没连服务器的
 *   客户端没有任何可做的事，摆出来只会让人以为哪里没配好。
 * ★ 播放模式必须调 `player.setPlayMode`，不能直接 patch 设置：那个动作同时重建 order
 *   （随机模式下当前曲留队首）并重算游标。只改设置的话，图标换了、下一首却按队列走。
 */
export function SettingsPage({ section }: { section: SettingsSection }) {
  const settings = useSettings((state) => state.settings)
  const patch = useSettings((state) => state.patch)
  const reset = useSettings((state) => state.reset)
  const player = usePlayer()
  const navigate = useUi((state) => state.navigate)
  const status = useAuth((state) => state.status)
  const username = useAuth((state) => state.username)
  const serverName = useAuth((state) => state.serverName)
  const logout = useAuth((state) => state.logout)
  const openLogin = useAuth((state) => state.openLogin)
  const update = useClientUpdate()
  const invalidate = useLibrary((state) => state.invalidate)
  const [scanning, setScanning] = useState(false)
  const authenticated = status === 'authenticated'

  const stats = useAsync(
    useCallback(
      async () => (authenticated ? getLibraryStats(requireClient()) : null),
      [authenticated]
    ),
    [authenticated]
  )
  const cache = useAsync(
    useCallback(
      async () => (authenticated ? getCacheStats(requireClient()) : null),
      [authenticated]
    ),
    [authenticated]
  )
  const musicPath = useAsync(
    useCallback(
      async () => (authenticated ? getMusicPath(requireClient()) : null),
      [authenticated]
    ),
    [authenticated]
  )

  const scan = async () => {
    setScanning(true)
    try {
      await startScan(requireClient(), false)
      toast('已开始扫描曲库', 'success')
      invalidate()
    } catch (error) {
      toast('启动扫描失败', 'error', error instanceof Error ? error.message : undefined)
    } finally {
      setScanning(false)
    }
  }

  const visible = SECTIONS
  const current = visible.some((item) => item.id === section) ? section : visible[0].id

  return (
    <div className="flex h-full min-h-0">
      <nav className="settings-nav border-line border-r flex w-[148px] flex-none flex-col gap-0.5 overflow-y-auto px-2 py-3">
        {visible.map((item) => (
          <button
            key={item.id}
            className={`nav-item rounded-md px-[9px] py-[6px] text-left text-[11px] transition-colors ${
              current === item.id
                ? 'bg-accent-soft font-semibold text-accent'
                : 'text-ink-2 hover:bg-[rgba(127,119,221,.07)] hover:text-ink'
            }`}
            onClick={() => navigate({ name: 'settings', section: item.id })}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="scroll min-w-0 flex-1 overflow-y-auto px-6 pb-6 pt-4">
        <div className="mb-3 text-[16px] font-bold tracking-[.2px] text-ink">设置</div>

        {current === 'general' ? (
          <div className="setting-card flex flex-col gap-1">
            {/* 登录状态：原型把身份信息放「常规」第一项，账号操作在右端 */}
            <div className="set-row flex items-center justify-between gap-4 border-b border-solid border-line py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`grid h-8 w-8 flex-none place-items-center rounded-full text-[10px] font-semibold ${
                    authenticated
                      ? 'bg-accent text-white'
                      : 'border border-solid border-line bg-surface-2 text-ink-3'
                  }`}
                >
                  <Icon name={authenticated ? 'i-user' : 'i-wifi'} className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <b className="truncate text-[11px] font-semibold text-ink">
                      {authenticated ? (username ?? '已登录') : '未登录 · 仅播放本机曲库'}
                    </b>
                    <i className="rounded-[4px] bg-accent-soft px-1 py-px text-[8.5px] not-italic text-accent">
                      {authenticated ? '已登录' : '未登录'}
                    </i>
                  </div>
                  <div className="mt-0.5 truncate text-[9.5px] text-ink-3">
                    {authenticated
                      ? `${serverName ?? ''} · 曲库、歌单与缓存跟随这个账号`
                      : '登录后曲库与歌单跟随账号；本地模式下与账号无关的设置照常生效'}
                  </div>
                </div>
              </div>
              <div className="flex flex-none gap-1.5">
                {authenticated ? (
                  <>
                    <button className="btn-soft sm" onClick={() => openLogin()}>
                      切换账号
                    </button>
                    <button className="btn-danger sm" onClick={() => void logout()}>
                      退出登录
                    </button>
                  </>
                ) : (
                  <button
                    className="btn-soft sm"
                    onClick={() => flashTip('原型没有登录表单页，这一版暂不实现登录')}
                  >
                    登录
                  </button>
                )}
              </div>
            </div>

            <Row label="界面密度" hint="紧凑只压行高与控件高度，字号不动">
              <select
                className={INPUT}
                value={settings.density}
                onChange={(event) =>
                  void patch({ density: event.target.value as 'comfortable' | 'compact' })
                }
              >
                <option value="comfortable">舒适</option>
                <option value="compact">紧凑</option>
              </select>
            </Row>
            <Row label="强调色跟随封面" hint="默认关闭：六皮肤的配色会被封面主色抹掉">
              <input
                type="checkbox"
                checked={settings.accentFromCover}
                onChange={(event) => void patch({ accentFromCover: event.target.checked })}
              />
            </Row>
            <Row label="主窗口不透明度" hint={`${settings.windowOpacity}%`}>
              <input
                type="range"
                min={30}
                max={100}
                value={settings.windowOpacity}
                onChange={(event) => void patch({ windowOpacity: Number(event.target.value) })}
              />
            </Row>
            <Row label="迷你窗不透明度" hint={`${settings.miniWindowOpacity}%`}>
              <input
                type="range"
                min={30}
                max={100}
                value={settings.miniWindowOpacity}
                onChange={(event) => void patch({ miniWindowOpacity: Number(event.target.value) })}
              />
            </Row>
          </div>
        ) : null}

        {current === 'play' ? (
          <div className="setting-card flex flex-col gap-1">
            <Row label="播放模式" hint="换模式会重建播放顺序；随机模式下当前曲留在队首">
              <select
                className={INPUT}
                value={player.playMode}
                onChange={(event) => player.setPlayMode(event.target.value as PlayMode)}
              >
                {PLAY_MODES.map((mode) => (
                  <option key={mode.id} value={mode.id}>
                    {mode.label}
                  </option>
                ))}
              </select>
            </Row>
            <Row label="音质偏好">
              <select
                className={INPUT}
                value={settings.quality}
                onChange={(event) =>
                  void patch({ quality: event.target.value as typeof settings.quality })
                }
              >
                <option value="original">原始</option>
                <option value="320">320k</option>
                <option value="192">192k</option>
                <option value="128">128k</option>
              </select>
            </Row>
            <Row label="音量归一化" hint="由后端按 EBU R128 处理（要服务端支持）">
              <input
                type="checkbox"
                checked={settings.volumeNormalize}
                onChange={(event) => void patch({ volumeNormalize: event.target.checked })}
              />
            </Row>
            <Row label="歌词字号" hint={`${settings.lyricFontSize}px`}>
              <input
                type="range"
                min={14}
                max={44}
                value={settings.lyricFontSize}
                onChange={(event) => void patch({ lyricFontSize: Number(event.target.value) })}
              />
            </Row>
            <Row label="显示翻译">
              <input
                type="checkbox"
                checked={settings.lyricShowTranslation}
                onChange={(event) => void patch({ lyricShowTranslation: event.target.checked })}
              />
            </Row>
            <Row label="显示罗马音">
              <input
                type="checkbox"
                checked={settings.lyricShowRoman}
                onChange={(event) => void patch({ lyricShowRoman: event.target.checked })}
              />
            </Row>
            <Row label="主窗口置顶">
              <input
                type="checkbox"
                checked={settings.alwaysOnTop}
                onChange={(event) => void patch({ alwaysOnTop: event.target.checked })}
              />
            </Row>
          </div>
        ) : null}

        {current === 'library' ? (
          <div className="setting-card flex flex-col gap-1">
            <Row label="曲库规模">
              <span className="text-[10.5px] text-ink-2">
                {stats.data
                  ? `${stats.data.total_songs} 首 · ${formatDurationLong(stats.data.total_duration)}`
                  : '正在读取…'}
              </span>
            </Row>
            <Row label="音乐目录" hint={musicPath.data?.path || '未配置'}>
              <button className="btn-soft" onClick={() => navigate({ name: 'folders', path: '' })}>
                按目录浏览
              </button>
            </Row>
            <Row label="扫描曲库" hint="重新扫描会沿用已配置的目录；新增与删除都会同步">
              <button className="btn-solid" disabled={scanning} onClick={() => void scan()}>
                {scanning ? '正在启动…' : '开始扫描'}
              </button>
            </Row>
          </div>
        ) : null}

        {current === 'cache' ? (
          <div className="setting-card flex flex-col gap-1">
            <Row label="本机磁盘缓存" hint="Chromium 的 HTTP 缓存，上限下次启动生效">
              <span className="text-[10.5px] text-ink-2">
                {settings.localCacheMaxSize > 0 ? formatBytes(settings.localCacheMaxSize) : '不限'}
              </span>
              <button
                className="btn-soft"
                onClick={() =>
                  void window.songloft.cache.clear().then(() => toast('本机缓存已清理', 'success'))
                }
              >
                清理
              </button>
            </Row>
            <Row label="服务端缓存占用" hint="封面缩略图 / 转码产物 / 插件静态资源">
              <span className="text-[10.5px] text-ink-2">
                {cache.data ? formatBytes(Number(cache.data.total_size ?? 0)) : '正在读取…'}
              </span>
            </Row>
          </div>
        ) : null}

        {current === 'network' ? (
          <div className="setting-card flex flex-col gap-1">
            <Row label="忽略 TLS 证书校验" hint="自签 / 内网证书。只影响本应用的默认会话">
              <input
                type="checkbox"
                checked={settings.allowInsecureTls}
                onChange={(event) => void patch({ allowInsecureTls: event.target.checked })}
              />
            </Row>
            <Row label="本机缓存上限" hint="0 = 不限；下次启动生效">
              <input
                type="number"
                className={INPUT}
                value={settings.localCacheMaxSize}
                onChange={(event) =>
                  void patch({ localCacheMaxSize: Number(event.target.value) || 0 })
                }
              />
            </Row>
          </div>
        ) : null}

        {current === 'shortcuts' ? (
          <div className="setting-card flex flex-col gap-1">
            {[
              ['空格', '播放 / 暂停'],
              ['Ctrl + ← / →', '上一首 / 下一首'],
              ['Ctrl + ↑ / ↓', '音量'],
              ['Ctrl + A', '全选当前列表（还有未加载的分页时按两下）'],
              ['Ctrl + K', '命令面板'],
              ['Esc', '收起满窗播放 / 关闭浮层'],
              ['← / →', '进度条获得焦点时前进 / 后退 5 秒']
            ].map(([key, desc]) => (
              <Row key={key} label={desc}>
                <kbd className="rounded border border-solid border-line bg-surface-2 px-1.5 py-0.5 text-[9.5px] text-ink-2">
                  {key}
                </kbd>
              </Row>
            ))}
          </div>
        ) : null}

        {current === 'about' ? (
          <div className="setting-card flex flex-col gap-1">
            <Row
              label="客户端更新"
              hint={update.check ? `最新 ${update.check.latestTag}` : '还没有查过'}
            >
              <button
                className="btn-soft"
                disabled={update.checking}
                onClick={() => void update.checkNow()}
              >
                {update.checking ? '正在检查…' : '检查更新'}
              </button>
              {update.check?.asset ? (
                <button
                  className="btn-solid"
                  disabled={update.downloading}
                  onClick={() => void update.download()}
                >
                  {update.downloading
                    ? `${Math.round(((update.progress?.received ?? 0) / Math.max(1, update.progress?.total ?? 1)) * 100)}%`
                    : '下载更新'}
                </button>
              ) : null}
            </Row>
            {update.error ? <div className="text-[10px] text-danger">{update.error}</div> : null}
            <Row label="恢复默认设置" hint="外观 / 播放 / 缓存阈值全部回到出厂值">
              <button
                className="btn-danger"
                onClick={() => {
                  void reset()
                  toast('已恢复默认设置', 'success')
                }}
              >
                恢复默认
              </button>
            </Row>
            <div className="mt-2 flex items-center gap-2 text-[9.5px] text-ink-3">
              <Icon name="i-logo" className="h-4 w-4" />
              Songloft Desktop · 基于 Electron / React
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
