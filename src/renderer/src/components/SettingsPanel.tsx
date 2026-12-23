import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Switch } from '@headlessui/react'
import {
  cancelFingerprintCompute,
  checkServerUpgrade,
  cleanCache,
  cleanMissingSongs,
  computeFingerprints,
  confirmServerUploadUpgrade,
  deleteSong,
  exportPlaylists,
  exportServerLogs,
  findDuplicates,
  getCacheConfig,
  getCacheStats,
  getDirectories,
  getFailedFingerprints,
  getFingerprintProgress,
  getFingerprintStatus,
  getGithubProxy,
  getHttpProxy,
  getMetadataRefreshProgress,
  getMusicPath,
  getProxyAllowlist,
  getScanProgress,
  getServerUpgradeProgress,
  importPlaylists,
  setGithubProxy,
  setHttpProxy,
  setProxyAllowlist,
  startMetadataRefresh,
  startScan,
  startServerUpgrade,
  updateCacheConfig,
  updateMusicPath,
  uploadServerBinary,
  validateCacheDir
} from '@/api/endpoints'
import type { ApiClient } from '@/api/client'
import { formatBytes, formatCount, formatDate, formatRelative, formatVersion } from '@/lib/format'
import { themes } from '@/lib/data'
import { requireClient, tryClient, useAuth } from '@/state/useAuth'
import { isMetadataRefreshRunning, isScanRunning, useLibrary } from '@/state/useLibrary'
import { useClientUpdate } from '@/state/useClientUpdate'
import { useSettings } from '@/state/useSettings'
import { toast } from '@/state/useToasts'
import { Icon } from './ui/Icon'
import { Select, type SelectOption } from './ui/Select'
import { Slider } from './ui/Slider'
import { StatRow } from './ui/StatRow'
import { Tooltip } from './ui/Tooltip'
import { DEFAULT_SETTINGS, type Settings } from '@/lib/settings'
import type { SettingsResetResult } from '@/state/useSettingsPane'
import type { AppInfo, LocalCacheStats } from '@shared/ipc'
import { serverCompatibility } from '@shared/compat'
import {
  CLIENT_CACHE_LIMIT_MAX,
  CLIENT_CACHE_LIMIT_MIN,
  CLIENT_CACHE_PRESETS,
  clampCacheLimit
} from '@shared/ui-settings'
import { isNewerVersion } from '@shared/version'
import { REPO_RELEASES_URL, REPO_URL } from '@shared/links'
import type {
  CacheConfig,
  CacheDirCheck,
  CacheStats,
  DirEntry,
  DuplicatesResult,
  DuplicateSong,
  FailedFingerprint,
  FingerprintProgress,
  FingerprintStatus,
  MetadataRefreshProgress,
  ScanProgress,
  ServerUpdateTarget,
  ServerUpgradeCheck,
  ServerUpgradeProgress,
  UploadedServerBinary
} from '@shared/types'

/* ── 外观分区（主题色 / 明暗）────────────────────────────── */

const MODE_OPTS = [
  { id: 'auto', label: '跟随系统' },
  { id: 'light', label: '明亮' },
  { id: 'dark', label: '暗黑' }
] as const

// 与标题栏「音乐/扩展」形态切换 segment 同款（WinTopBar/ExtendedMode 的 .segment 类串）
const MODE_SEG =
  '[&_button.active]:bg-surface [&_button.active]:text-accent [&_button.active]:font-semibold [&_button.active]:shadow-[0_1px_3px_rgba(0,0,0,.08)] [&_button:not(.active):hover]:text-accent [&_button]:text-ink-3 [&_button]:text-ui [&_button]:px-2.5 [&_button]:py-[3px] [&_button]:rounded-ctl [&_button]:whitespace-nowrap [&_button]:cursor-pointer items-center bg-surface-2 border-line border-solid border flex gap-0.5 p-0.5 rounded-ctl'

/** 读当前生效的主题 token 色（<html> 上的皮肤块 / inline 值），带皮肤与明暗语义；取不到回落空串 */
function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

// 设置页是单页长滚动：导航项不再是切页 Tab，而是锚点——点一下滚到对应 section；
// 内容较多的分区再挂子锚点（sub）定位到具体分组，子级展开/收起跟随父级高亮（scroll-spy 驱动）。
const ALL_NAV = [
  { id: 'sec-general', label: '常规', icon: 'i-gear' },
  { id: 'sec-appearance', label: '外观', icon: 'i-palette' },
  { id: 'sec-play', label: '播放', icon: 'i-play' },
  {
    id: 'sec-library',
    label: '音乐库',
    icon: 'i-library',
    sub: [
      { id: 'lib-scan', label: '扫描' },
      { id: 'lib-meta', label: '元数据维护' },
      { id: 'lib-maint', label: '曲库维护' },
      { id: 'lib-backup', label: '歌单备份' }
    ]
  },
  {
    id: 'sec-cache',
    label: '缓存',
    icon: 'i-db',
    sub: [
      { id: 'cache-server', label: '服务器缓存' },
      { id: 'cache-client', label: '客户端缓存' }
    ]
  },
  {
    id: 'sec-network',
    label: '网络',
    icon: 'i-wifi',
    sub: [
      { id: 'net-proxy', label: '代理' },
      { id: 'net-security', label: '安全' }
    ]
  },
  { id: 'sec-keys', label: '快捷键', icon: 'i-keyboard' },
  {
    id: 'sec-about',
    label: '关于',
    icon: 'i-compass',
    sub: [
      { id: 'about-version', label: '版本与更新' },
      { id: 'about-log', label: '日志' },
      { id: 'about-license', label: '许可与构建' }
    ]
  }
] as const

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <Switch checked={on} onChange={onChange} className={`switch${on ? ' on' : ''}`} />
}

function ServiceTag() {
  return <i className="sr-tag">服务端</i>
}

/** 吸顶的分区标题：当前子分类名（now）显示在行右端，随滚动联动变化 */
function SecTitle({ label, now }: { label: string; now?: string }) {
  return (
    <h4>
      {label}
      {now ? <span className="sec-now">{now}</span> : null}
    </h4>
  )
}

function Row({
  title,
  sub,
  children,
  extra,
  tag = false,
  /** 传入后整行头部（标题行 + 副标题）可点击，用于折叠类行 */
  onHeaderClick
}: {
  title: string
  sub?: ReactNode
  children?: ReactNode
  /** 需要铺在整行下方的附加内容（统计块 / 进度条 / 按钮组等），渲染在 sub 之后 */
  extra?: ReactNode
  tag?: boolean
  onHeaderClick?: () => void
}) {
  const clickable = typeof onHeaderClick === 'function'
  const headProps = clickable
    ? {
        role: 'button' as const,
        tabIndex: 0,
        onClick: onHeaderClick,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onHeaderClick()
          }
        }
      }
    : {}
  return (
    <div className={`set-row${clickable ? ' clickable' : ''}`}>
      <div className="sr-head" {...headProps}>
        <b>
          {title}
          {tag ? <ServiceTag /> : null}
        </b>
        {children}
      </div>
      {sub ? (
        <span className="sr-sub" {...(clickable ? { onClick: onHeaderClick } : {})}>
          {sub}
        </span>
      ) : null}
      {extra}
    </div>
  )
}

/** 键帽串：组合键用 + 串联，如 [Ctrl/Cmd, F] → Ctrl/Cmd + F */
function Keys({ keys }: { keys: readonly string[] }) {
  return (
    <div className="sr-ctl">
      {keys.map((k, i) => (
        <Fragment key={k}>
          {i > 0 ? <span className="kbd-plus">+</span> : null}
          <kbd className="kbd">{k}</kbd>
        </Fragment>
      ))}
    </div>
  )
}

/** 全局快捷键清单：动作在左、键帽在右（判定与执行见 lib/shortcuts 与 lib/use-global-shortcuts） */
const SHORTCUTS = [
  { keys: ['空格'], title: '播放 / 暂停', sub: '在任意页面生效；输入框与按钮上不抢按键' },
  {
    keys: ['Ctrl/Cmd', '←/→'],
    title: '上一首 / 下一首',
    sub: '按播放队列顺序切歌，随机模式下同样有效'
  },
  {
    keys: ['Esc'],
    title: '取消满屏播放',
    sub: '满窗播放时生效（队列 / 投送框开着时先收它们）'
  },
  {
    keys: ['Ctrl/Cmd', 'F'],
    title: '聚焦到搜索框',
    sub: '窄窗会先展开搜索框；已有内容全选，直接输入即替换'
  },
  {
    keys: ['Alt', '←'],
    title: '返回上一页',
    sub: '歌单详情回列表、文件夹回上级目录、搜索回原页；在扩展面先切回原生面'
  },
  { keys: ['↑/↓'], title: '调音量', sub: '每次 5%；输入框与滑条上不抢按键' },
  { keys: ['f'], title: '收藏 / 取消收藏', sub: '对当前曲目生效；输入框里打字母不受影响' },
  {
    keys: ['Ctrl/Cmd', 'L'],
    title: '桌面歌词窗',
    sub: '开关独立的悬浮歌词窗（与播放条上那颗 CC 同效）'
  },
  {
    keys: ['Ctrl/Cmd', 'A'],
    title: '全选 / 扩展筛选',
    sub: '按一次全选当前，再按一次将范围扩到整份筛选（3 秒内有效）'
  }
] as const

/* 排除目录三种页签：提示语与输入框 placeholder 各不相同（设计稿口径） */
const EX_TIPS = [
  '路径中任何一层出现同名目录名都会被排除，扫描时跳过整棵子树',
  '排除某个具体路径以及它下面的所有内容（可配合下方的目录树点选）',
  '这些目录不会被自动创建成歌单，但歌曲仍会被扫描入库'
]
const EX_PLACEHOLDERS = [
  '输入目录名称，例如 Covers',
  '输入服务器上的绝对路径，例如 /data/music/Albums/Singles',
  '输入目录名称，例如 downloads'
]
/* 路径排除的目录树：数据来自后端 /scan/directories（按展开懒加载），勾选 = 把
   该目录的路径加入/移出路径排除列表 */

/* 全部下拉的选项表：数值档位与 Settings 的 number 字段一一对应，
   新增选项在这里补一行即可（弹层文案与 Row 副标题同源，不会两边漂移）。
   之前原生 <select> 不写 value 时选项值是文案，Number(文案) 得 NaN——
   换成 Select 组件后由 value 显式给出，这个隐患一并消除。 */
const STARTUP_OPTS = [
  { value: 0, label: '恢复上次播放' },
  { value: 1, label: '打开首页' }
] as const satisfies readonly SelectOption[]
const QUALITY_OPTS = [
  { value: 0, label: '原始' },
  { value: 1, label: '较高 320k' },
  { value: 2, label: '标准 192k' },
  { value: 3, label: '节省流量 128k' }
] as const satisfies readonly SelectOption[]
/* 扫描后自动创建歌单：四档口径来自设计稿，desc 同时用作 Row 副标题 */
const AUTO_PLAYLIST_OPTS = [
  { value: 0, label: '关闭', desc: '扫描后不自动生成歌单' },
  { value: 1, label: '按文件夹', desc: '每个文件夹创建独立歌单' },
  { value: 2, label: '按顶层文件夹', desc: '子文件夹的曲目合并到一级文件夹歌单' },
  { value: 3, label: '包含子目录', desc: '歌曲同时出现在所有上级文件夹歌单' }
] as const satisfies readonly SelectOption[]
/* 标题来源：双行选项口径来自设计稿 */
const TITLE_SOURCE_OPTS = [
  { value: 0, label: '歌曲元数据', desc: '优先读音频文件里的标题 / 歌手标签' },
  { value: 1, label: '文件名', desc: '直接拿文件名（去掉扩展名）当标题，适合文件名已编号的情况' }
] as const satisfies readonly SelectOption[]
/* 自动扫描间隔：关闭置顶 + 间隔按长短升序，口径来自设计稿（8 档，无描述行）；
   每 1 小时 = 3，默认值见 settings.ts（DEFAULT_SETTINGS.scanInterval 同步改） */
const SCAN_INTERVAL_OPTS = [
  { value: 0, label: '关闭' },
  { value: 1, label: '每 10 分钟' },
  { value: 2, label: '每 30 分钟' },
  { value: 3, label: '每 1 小时' },
  { value: 4, label: '每 3 小时' },
  { value: 5, label: '每 6 小时' },
  { value: 6, label: '每 12 小时' },
  { value: 7, label: '每 24 小时' }
] as const satisfies readonly SelectOption[]
const CACHE_MAX_OPTS = [
  { value: 0, label: '不限' },
  { value: 1, label: '512 MB' },
  { value: 2, label: '1 GB' },
  { value: 3, label: '2 GB' },
  { value: 4, label: '5 GB' },
  { value: 5, label: '10 GB' },
  { value: 6, label: '20 GB' },
  { value: 7, label: '50 GB' },
  { value: 8, label: '100 GB' }
] as const satisfies readonly SelectOption[]
/*
 * 本机缓存上限：预设档 + 「自定义…」。
 *
 * ★ 值与落盘口径都是**字节**（uiSettings.clientCacheLimit，0 = 不限制）：以前这里是 0–3
 *   的档位，自定义大小表达不了，且与顶层 localCacheMaxSize 的默认值一度不一致。
 * ★ 自定义走哨兵值 -1（不可能与真实字节数撞），选中它只是打开输入弹窗，不落值。
 */
const CLIENT_CACHE_MAX_OPTS: readonly SelectOption<number>[] = CLIENT_CACHE_PRESETS.map(
  (bytes) => ({
    value: bytes,
    label: bytes === 0 ? '不限制' : formatBytes(bytes)
  })
)
const CACHE_LIMIT_CUSTOM = -1
const CACHE_LIMIT_CUSTOM_OPT: SelectOption<number> = { value: CACHE_LIMIT_CUSTOM, label: '自定义…' }
/** 自定义上限的单位：只有 MB / GB 两档，输入框里永远是「数值」，换算是这一处的事 */
const CACHE_LIMIT_UNIT_OPTS: readonly SelectOption<'MB' | 'GB'>[] = [
  { value: 'MB', label: 'MB' },
  { value: 'GB', label: 'GB' }
]

/** 自定义上限弹窗里的数值输入 → 字节；越界返回 null（调用方就地提示，不关闭弹窗） */
function parseCacheLimit(value: string, unit: 'MB' | 'GB'): number | null {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return null
  const bytes = n * (unit === 'GB' ? 1024 ** 3 : 1024 ** 2)
  if (bytes < CLIENT_CACHE_LIMIT_MIN || bytes > CLIENT_CACHE_LIMIT_MAX) return null
  return clampCacheLimit(bytes)
}

/* 服务端缓存上限档位（字节，0 = 不限）：与 CACHE_MAX_OPTS 的档位名按位对应，
   下拉直接以字节为值读写后端配置（updateCacheConfig 收的就是字节） */
const CACHE_MAX_BYTES = [
  0,
  512 * 1024 ** 2,
  1024 ** 3,
  2 * 1024 ** 3,
  5 * 1024 ** 3,
  10 * 1024 ** 3,
  20 * 1024 ** 3,
  50 * 1024 ** 3,
  100 * 1024 ** 3
] as const

/** 上限字节的显示文案：档位内用档位名，档位外退回通用字节格式化 */
function cacheMaxLabel(bytes: number): string {
  if (bytes <= 0) return '不限'
  const idx = (CACHE_MAX_BYTES as readonly number[]).indexOf(bytes)
  return idx >= 0 ? (CACHE_MAX_OPTS[idx]?.label ?? formatBytes(bytes)) : formatBytes(bytes)
}

/*
 * 落盘转码的两个维度，取值域来自后端（swagger + scan.go 校验）：
 *   transcode_format ∈ '' / mp3 / m4a / ogg / flac / wav（空 = 不转码，按原格式落盘）
 *   transcode_quality ∈ '' / 320 / 192 / 128（空或非法 = 最高质量，只对有损格式生效）
 * 码率下拉只在选了有损格式时出现（与旧版口径一致）。
 */
const TRANSCODE_FORMAT_OPTS: SelectOption<string>[] = [
  { value: '', label: '原始（不转码）' },
  { value: 'mp3', label: 'MP3' },
  { value: 'm4a', label: 'M4A' },
  { value: 'ogg', label: 'OGG' },
  { value: 'flac', label: 'FLAC' },
  { value: 'wav', label: 'WAV' }
]
const TRANSCODE_QUALITY_OPTS: SelectOption<string>[] = [
  { value: '', label: '最高质量' },
  { value: '320', label: '320 kbps' },
  { value: '192', label: '192 kbps' },
  { value: '128', label: '128 kbps' }
]
const LOSSY_FORMATS = new Set(['mp3', 'm4a', 'ogg'])
/*
 * 顺序不跟着原版改（原版是 关闭 / 仅检查 / 自动下载）：`uiSettings.updateMode` 是**数字索引**
 * 持久化的（见 useSettingsPane 的 UPDATE_MODES），换序会让用户已存的档位语义翻转。
 * 差别只靠 desc 说清。
 */
const UPDATE_MODE_OPTS = [
  { value: 0, label: '仅检查更新', desc: '启动时查一次，有新版本才提示' },
  { value: 1, label: '关闭更新', desc: '启动时不检查客户端更新，也不自动下载' },
  { value: 2, label: '自动下载更新', desc: '检查到新版本后自动把安装包下到本机' }
] as const satisfies readonly SelectOption[]
const LOG_LEVEL_OPTS = [
  { value: 0, label: '警告' },
  { value: 1, label: '错误' },
  { value: 2, label: '信息' },
  { value: 3, label: '调试' }
] as const satisfies readonly SelectOption[]

function errText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 备份文件名里的日期戳：2026-11-24 */
function dateStamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** 元数据刷新的状态 → 文案（取值见 MetadataRefreshStatus） */
const REFRESH_STATUS_LABEL: Record<string, string> = {
  idle: '空闲',
  running: '进行中',
  cancelling: '正在取消',
  done: '已完成',
  cancelled: '已取消',
  failed: '执行失败'
}

/*
 * —— 设置页的两个清单弹窗（旧版 DuplicatesModal / FailedFingerprintsModal 的移植）——
 * 视觉沿用本面板的 set-dlg 弹窗口径；清单类内容 330px 装不下，宽度放宽到 620px。
 */

/** 重复检测结果：逐组列出同一指纹的副本，可单条删除曲库记录（只删记录，不动本地文件） */
function DuplicatesModal({ result, onClose }: { result: DuplicatesResult; onClose: () => void }) {
  const [busyId, setBusyId] = useState<number | null>(null)
  const [removed, setRemoved] = useState<number[]>([])

  // Esc 关闭：清单弹窗自己的生命线，不依赖面板那份合并的 Escape effect
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const deleteDuplicate = (song: DuplicateSong) => {
    if (!window.confirm(`从曲库删除记录「${song.title}」？（不会删除本地文件）`)) return
    const client = tryClient()
    if (!client) {
      toast('这一项要登录服务器后才能使用', 'error')
      return
    }
    setBusyId(song.id)
    void deleteSong(client, song.id, false)
      .then(() => {
        setRemoved((prev) => [...prev, song.id])
        toast('已从曲库删除该记录', 'success')
        // 删记录也是曲库变了：列表、歌单计数、统计跟一遍
        useLibrary.getState().invalidate()
      })
      .catch((error: unknown) =>
        toast('删除失败', 'error', error instanceof Error ? error.message : undefined)
      )
      .finally(() => setBusyId(null))
  }

  return (
    <div className="set-mask open">
      <div
        className="set-dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dup-res-title"
        style={{ width: 'min(620px, 94vw)' }}
      >
        <div className="sd-h">
          <b id="dup-res-title">{`重复歌曲：${result.total_groups} 组 / ${result.total_duplicates} 首`}</b>
          <button className="sd-x" onClick={onClose} aria-label="关闭">
            <Icon name="i-close" className="h-[13px] w-[13px]" />
          </button>
        </div>
        {result.groups.length === 0 ? (
          <>
            <Icon name="i-check" className="text-[#35c88c] mx-auto my-4 h-7 w-7" />
            <p className="sd-p text-center">
              没有发现重复 —— 要么曲库本来就干净，要么指纹还没算完（指纹没算完时这个结果不可靠）
            </p>
          </>
        ) : (
          <>
            <p className="sd-p">
              同一指纹说明是同一段音频的不同副本。删除只移除曲库记录，不会删本地文件；留哪一份请自己决定（一般留码率更高的）。
            </p>
            <div className="mt-0 max-h-[46vh] overflow-y-auto pr-1">
              {result.groups.map((group, groupIndex) => (
                <div key={group.fingerprint || groupIndex} className="mb-4">
                  <div className="mb-1.5 text-ui font-semibold text-ink-2">
                    第 {groupIndex + 1} 组 · {group.songs.length} 个副本
                  </div>
                  {group.songs.map((song) => (
                    <div
                      key={song.id}
                      className="flex items-center justify-between gap-3 border-b border-line px-2.5 py-2 last:border-b-0"
                      style={{ opacity: removed.includes(song.id) ? 0.4 : 1 }}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-body text-ink">
                          {song.title}
                          {song.artist ? (
                            <span className="text-ink-3"> — {song.artist}</span>
                          ) : null}
                        </div>
                        <div className="truncate text-ui text-ink-3">
                          {song.format ? song.format.toUpperCase() : '?'} ·{' '}
                          {Math.round(song.bit_rate / 1000)}kbps · {formatBytes(song.file_size)} ·{' '}
                          {song.file_path}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-danger sm flex-none"
                        disabled={busyId === song.id || removed.includes(song.id)}
                        onClick={() => deleteDuplicate(song)}
                      >
                        <Icon name="i-trash" className="h-3 w-3" />
                        {removed.includes(song.id)
                          ? '已删除'
                          : busyId === song.id
                            ? '删除中…'
                            : '删这条'}
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
        <div className="sd-f">
          <button className="lib-primary" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}

/** 后端给的是 unix 秒（0 = 没试过），转成 formatRelative 认的 ISO 串 */
function unixSecondsToIso(seconds: number): string {
  return seconds > 0 ? new Date(seconds * 1000).toISOString() : ''
}

/** 指纹计算失败清单：逐条列原因，「重试这些歌曲」清掉失败标记后重算 */
function FailedFingerprintsModal({
  items,
  loading,
  onRetry,
  onClose
}: {
  items: FailedFingerprint[]
  loading: boolean
  onRetry: () => void
  onClose: () => void
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="set-mask open">
      <div
        className="set-dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fp-fail-title"
        style={{ width: 'min(620px, 94vw)' }}
      >
        <div className="sd-h">
          <b id="fp-fail-title">{loading ? '指纹计算失败' : `指纹计算失败：${items.length} 首`}</b>
          <button className="sd-x" onClick={onClose} aria-label="关闭">
            <Icon name="i-close" className="h-[13px] w-[13px]" />
          </button>
        </div>
        {loading ? (
          <p className="sd-p">正在读取失败清单…</p>
        ) : items.length === 0 ? (
          <>
            <Icon name="i-check" className="text-[#35c88c] mx-auto my-4 h-7 w-7" />
            <p className="sd-p text-center">没有失败的歌曲 · 当前所有本地歌曲都算出了指纹</p>
          </>
        ) : (
          <>
            <p className="sd-p">
              这些歌曲反复算不出指纹，后端已记下「试过了」—— 不会每轮扫描再把它们捞出来白跑
              ffmpeg。常见原因：文件损坏、没有音轨、格式不受支持。文件修好后点「重试这些歌曲」。
            </p>
            <div className="mt-0 max-h-[46vh] overflow-y-auto pr-1">
              {items.map((item) => (
                /* 三行一组的行距：标题自带 1.5 行高，元数据两行各自加 3px 上距 ——
                   原来全走 body 的 1.4 且零间隔，三行糊成一团（2026-11-28 反馈） */
                <div key={item.id} className="mb-3 last:mb-0">
                  <div className="truncate text-body leading-[1.5] text-ink">
                    {item.title}
                    {item.artist ? <span className="text-ink-3"> — {item.artist}</span> : null}
                  </div>
                  <div className="mt-[3px] truncate text-ui leading-[1.5] text-ink-3">
                    {item.file_path}
                    {item.attempted_at > 0
                      ? ` · ${formatRelative(unixSecondsToIso(item.attempted_at))}`
                      : ''}
                  </div>
                  <div className="mt-[3px] text-danger truncate text-ui leading-[1.5]">
                    {item.error || '未知原因'}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="sd-f">
          <button className="btn-soft" onClick={onClose}>
            关闭
          </button>
          <button
            className="lib-primary"
            disabled={loading || items.length === 0}
            onClick={onRetry}
          >
            <Icon name="i-refresh" className="h-3 w-3" />
            重试这些歌曲
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─────────────────────── 更新弹窗（客户端 / 服务端） ─────────────────────── */

/**
 * AppImage、免安装 zip、tar.gz 这类**没有安装语义**：没有「装」这一步，拉起安装程序
 * 也接不住，所以「立即更新」只对安装器形态摆出来（挑包口径见 shared/update.ts 的
 * installableExtensions —— AppImage 宿主挑的是 .appimage，正好落进免安装那一半）。
 */
const INSTALLER_EXTENSIONS = ['.exe', '.dmg', '.deb'] as const

function isInstallerFile(name: string): boolean {
  const lower = name.toLowerCase()
  return INSTALLER_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

/** 客户端更新：查 → 下 → 交给系统安装；状态全在 useClientUpdate，弹窗只是它的观察窗 */
function ClientUpdateModal({
  currentVersion,
  onClose
}: {
  currentVersion: string
  onClose: () => void
}) {
  const { check, checking, error, downloading, progress, file, downloadError, installing } =
    useClientUpdate()
  const checkNow = useClientUpdate((s) => s.checkNow)
  const download = useClientUpdate((s) => s.download)
  const cancel = useClientUpdate((s) => s.cancel)
  const revealFile = useClientUpdate((s) => s.revealFile)
  const install = useClientUpdate((s) => s.installPending)

  // 每次打开都重新查一次：上一次的结果可能是几分钟前的，而这里本来就只有一个入口
  useEffect(() => {
    void checkNow()
  }, [checkNow])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // 与其它全局 Esc（大屏 / 队列浮层）解耦：这一下只属于本弹窗
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const newer = check !== null && isNewerVersion(check.latestTag, currentVersion)
  const released = formatDate(check?.publishedAt)
  const asset = check?.asset ?? null
  const percent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.received / progress.total) * 100))
      : null
  const canDownload = newer && asset !== null && !downloading && file === null

  // 下载到的文件名与 check.asset 同源（主进程就是按它落的名）；asset 不在时从路径兜底
  const downloadedName = check?.asset?.name ?? file?.path.split(/[\\/]/).pop() ?? ''
  const installer = file !== null && isInstallerFile(downloadedName)

  return (
    <div
      className="set-mask open"
      /* 点遮罩关闭：判定挂在遮罩自己身上，点到面板里的不会冒到这里 */
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="set-dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cu-title"
        style={{ width: 'min(470px, 94vw)' }}
      >
        <div className="sd-h">
          <b id="cu-title">客户端更新</b>
          <button className="sd-x" onClick={onClose} aria-label="关闭">
            <Icon name="i-close" className="h-[13px] w-[13px]" />
          </button>
        </div>
        {/* 当前版本永远有：它来自本机，不必等网络 */}
        <div className="mb-2.5 flex flex-col">
          <StatRow label="当前版本" value={formatVersion(currentVersion)} />
          {check?.latestTag ? (
            <StatRow label="最新版本" value={formatVersion(check.latestTag)} />
          ) : null}
          {released ? <StatRow label="发布时间" value={released} /> : null}
          {/* 安装包这一行只有在「挑到了本机那份」时才摆：挑不到时说「有 XXX MB」只会误导 */}
          {newer && asset ? (
            <StatRow
              label="安装包"
              value={`${asset.name}${asset.size > 0 ? ` · ${formatBytes(asset.size)}` : ''}`}
            />
          ) : null}
        </div>
        <div
          className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-ui leading-[1.5] ${
            error || downloadError
              ? 'bg-[rgba(229,83,75,.08)] text-danger'
              : 'bg-surface-2 text-ink-2'
          }`}
        >
          <Icon
            name={
              error || downloadError
                ? 'i-alert'
                : checking
                  ? 'i-refresh'
                  : newer
                    ? 'i-sparkles'
                    : 'i-check'
            }
            className={`h-3.5 w-3.5 flex-none${checking ? ' animate-spin' : ''}`}
          />
          <span className="min-w-0 flex-1">
            {error ??
              downloadError ??
              (checking
                ? '正在检查 GitHub 上的最新版本…'
                : newer
                  ? asset
                    ? `有新版本 ${formatVersion(check.latestTag)}，可以下载安装包`
                    : `有新版本 ${formatVersion(check?.latestTag ?? '')}，但这次的发布里没有本机可用的安装包，到发布页看`
                  : '已经是最新版本')}
          </span>
        </div>
        {downloading ? (
          <div className="mt-3">
            <div
              className="lib-prog"
              role="progressbar"
              aria-valuenow={percent ?? 0}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <i style={{ width: `${percent ?? 0}%` }} />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3">
              <span className="text-ui text-ink-3">
                {percent !== null ? `${percent}% · ` : ''}
                {formatBytes(progress?.received ?? 0)}
                {progress && progress.total > 0 ? ` / ${formatBytes(progress.total)}` : ''}
              </span>
              <button className="btn-soft sm" onClick={cancel}>
                取消
              </button>
            </div>
          </div>
        ) : null}
        {file ? (
          <>
            <div className="mt-2.5 flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1.5 text-ui text-ink-2">
              <Icon name="i-check" className="text-[#35c88c] h-3.5 w-3.5 flex-none" />
              <span className="min-w-0 truncate">安装包已保存到 {file.path}</span>
            </div>
            <p className="sd-p mb-0 mt-1.5">
              {installer
                ? '点「立即更新」会启动系统安装程序并关闭应用。也可以到所在文件夹手动安装，应用不会自己替换自身的二进制。'
                : '这份安装包没有安装语义（AppImage / 免安装版）：到所在文件夹里运行或解压来用新版，应用不会自己替换自身的二进制。'}
            </p>
          </>
        ) : null}
        <div className="sd-f">
          {/* 检查失败时也给这条路：网络能到发布页而查不到 API 是常见情形（代理只挑了 API） */}
          <button
            className={canDownload ? 'btn-soft' : 'lib-primary'}
            onClick={() =>
              void window.songloft.shell.openExternal(check?.latestUrl || REPO_RELEASES_URL)
            }
          >
            <Icon name="i-link" className="h-3 w-3" />
            打开发布页
          </button>
          {canDownload ? (
            <button className="lib-primary" onClick={() => void download()}>
              <Icon name="i-download" className="h-3 w-3" />
              下载安装包
            </button>
          ) : null}
          {/* 只有安装器形态才接得进系统安装程序；免安装形态只给「打开所在文件夹」 */}
          {installer ? (
            <button
              className={canDownload ? 'btn-soft' : 'lib-primary'}
              disabled={installing}
              onClick={() => void install()}
            >
              <Icon name="i-restore" className="h-3 w-3" />
              {installing ? '正在启动安装程序…' : '立即更新'}
            </button>
          ) : null}
          {file ? (
            <button className="btn-soft" disabled={installing} onClick={() => void revealFile()}>
              <Icon name="i-folder" className="h-3 w-3" />
              打开所在文件夹
            </button>
          ) : null}
          <button className="btn-soft" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  )
}

/** 进度状态 → 文案。取值见 ServerUpgradeProgress */
const UPGRADE_STATUS_LABEL: Record<string, string> = {
  idle: '空闲',
  uploading: '正在上传',
  downloading: '正在下载升级包',
  testing: '正在校验',
  replacing: '正在替换二进制',
  resetting: '正在回退',
  restarting: '正在重启服务',
  failed: '升级失败'
}

/**
 * 「已经收工」的状态。
 *
 * ★ 协议里**没有** completed —— 后端换完二进制就 exit(0) 交给容器重启，那一帧的 status 是
 *   restarting。拿 completed 当完成判据会永远等不到。
 */
const UPGRADE_DONE_STATUS = new Set(['restarting', 'completed'])

/** 通道名（后端给的是 stable / dev） */
function channelLabel(channel: string): string {
  if (channel === 'stable') return '正式版'
  if (channel === 'dev') return '测试版'
  return channel || '未知通道'
}

/**
 * 服务端升级。
 *
 * 两条路：让服务端自己去 GitHub 拉（Docker 部署可用），或者把本地那份二进制传上去。
 * 上传刻意分两段（上传校验 → 确认替换）：先让服务端把文件读一遍、把版本与通道报回来，
 * 由人确认「这确实是我要装的那份」，再落地。跨通道升级尤其需要这一道 —— 装错了会把通道切过去。
 */
function UpgradeModal({ onClose }: { onClose: () => void }) {
  const [check, setCheck] = useState<ServerUpgradeCheck | null>(null)
  const [checking, setChecking] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState(0)
  /** 上传完成、等着人确认的那份文件 */
  const [uploaded, setUploaded] = useState<UploadedServerBinary | null>(null)
  const [uploadPercent, setUploadPercent] = useState<number | null>(null)
  const [starting, setStarting] = useState(false)
  const [progress, setProgress] = useState<ServerUpgradeProgress | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  /** GitHub 代理：检查与升级都得显式带给后端（后端不会去读自己存的那份配置） */
  const proxyRef = useRef('')

  const runCheck = useCallback((): void => {
    setChecking(true)
    setError(null)
    // 已经收工的进度（失败 / 重启完）别再占着版面：重新检查就是要回到「能不能升」这一页，
    // 但**正在跑**的那份要留着 —— 打开弹窗时它会先被拉回来，清掉就等于把进度抹了
    setProgress((prev) =>
      prev && (UPGRADE_DONE_STATUS.has(prev.status) || prev.status === 'failed') ? null : prev
    )
    void checkServerUpgrade(requireClient(), proxyRef.current)
      .then((next) => {
        setCheck(next)
        setSelected(0)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '检查更新失败'))
      .finally(() => setChecking(false))
  }, [])

  useEffect(() => {
    // 升级可能是上次打开弹窗时起的（甚至是别的客户端起的）：先问一句进度，
    // 否则关掉再打开，进度条会从零开始，看着像又升了一遍
    void getServerUpgradeProgress(requireClient())
      .then((next) => {
        if (next.status !== 'idle') setProgress(next)
      })
      .catch(() => undefined)
    // 代理取回来再查：墙内没有它，/upgrade/check 会一直等到超时（后端不会自动读那项配置）
    void getGithubProxy(requireClient())
      .catch(() => '')
      .then((value) => {
        proxyRef.current = value
        runCheck()
      })
  }, [runCheck])

  // Esc 也能关（升级在服务端后台跑，关掉不会中断它）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // 与其它全局 Esc（大屏 / 队列浮层）解耦：这一下只属于本弹窗
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const status = progress?.status ?? 'idle'
  const done = UPGRADE_DONE_STATUS.has(status)
  const failed = status === 'failed'
  const running = progress !== null && !done && !failed
  const busy = checking || starting || uploadPercent !== null || running

  // 只要还在跑就一直问，1 秒一次：后端那几步都是秒级推进，再密没必要
  useEffect(() => {
    if (!running) return
    const pollRef = window.setInterval(() => {
      void getServerUpgradeProgress(requireClient())
        .then((next) => {
          // idle 是「还没开始」：刚点完升级时后端还在调度，丢掉这一帧，别把进度打回去
          if (next.status !== 'idle') setProgress(next)
        })
        // 升级成功后服务端会 exit，重启那几秒连不上是正常的，别把弹窗画成失败
        .catch(() => undefined)
    }, 1000)
    return () => window.clearInterval(pollRef)
  }, [running])

  const targets = check?.updates ?? []
  /*
   * 老后端只给扁平的 latest_version / release_notes（没有 updates）。那时退回一条，
   * 通道按 stable 走 —— 后端自己挑扁平字段时也是「优先 stable，其次 dev」。
   */
  const fallback: ServerUpdateTarget[] =
    check?.has_update && check.latest_version
      ? [{ type: 'stable', version: check.latest_version, release_notes: check.release_notes }]
      : []
  const list = targets.length > 0 ? targets : fallback
  const target = list[selected] ?? list[0]

  const canUpload = (check?.is_docker ?? true) && !busy && progress === null
  const canStartOnline =
    Boolean(check?.is_docker && check.has_update && target) && !busy && progress === null

  const onFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const picked = event.target.files?.[0]
    // 清掉 value：同一个文件想再选一次时，change 也得照样触发
    event.target.value = ''
    if (!picked) return
    setError(null)
    setUploaded(null)
    setUploadPercent(0)
    void uploadServerBinary(requireClient(), picked, (sent, total) => {
      setUploadPercent(total > 0 ? Math.round((sent / total) * 100) : 0)
    })
      .then((info) => {
        setUploaded(info)
        toast('已上传，等待确认', 'success', info.version ? formatVersion(info.version) : undefined)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '上传失败'))
      .finally(() => setUploadPercent(null))
  }

  const startOnline = (): void => {
    if (!target) return
    setStarting(true)
    setError(null)
    void startServerUpgrade(requireClient(), target.type, proxyRef.current)
      .then(() =>
        setProgress({
          status: 'downloading',
          progress: 0,
          current_step: '已请求升级，等待服务端开始'
        })
      )
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '升级请求失败'))
      .finally(() => setStarting(false))
  }

  const confirmUpload = (): void => {
    setStarting(true)
    setError(null)
    void confirmServerUploadUpgrade(requireClient())
      .then(() => {
        setUploaded(null)
        setProgress({ status: 'replacing', progress: 0, current_step: '已确认，正在替换二进制' })
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '确认失败'))
      .finally(() => setStarting(false))
  }

  const percent = progress ? Math.min(100, Math.max(0, progress.progress)) : 0

  return (
    <div
      className="set-mask open"
      /* 点遮罩关闭，但升级进行中（busy）不行 —— 别让误触把人甩出唯一的进度入口 */
      onClick={(e) => {
        if (busy) return
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="set-dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="up-title"
        style={{ width: 'min(470px, 94vw)' }}
      >
        <div className="sd-h">
          <b id="up-title">服务端更新</b>
          <button className="sd-x" onClick={onClose} aria-label="关闭">
            <Icon name="i-close" className="h-[13px] w-[13px]" />
          </button>
        </div>

        {error ? (
          <div className="mb-2.5 flex items-center gap-1.5 rounded-md bg-[rgba(229,83,75,.08)] px-2 py-1.5 text-ui leading-[1.5] text-danger">
            <Icon name="i-alert" className="h-3.5 w-3.5 flex-none" />
            <span className="min-w-0 flex-1">{error}</span>
          </div>
        ) : null}

        {uploaded ? (
          <>
            <div
              className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-ui leading-[1.5] ${
                uploaded.channel_mismatch
                  ? 'bg-[rgba(229,83,75,.08)] text-danger'
                  : 'bg-surface-2 text-ink-2'
              }`}
            >
              <Icon
                name={uploaded.channel_mismatch ? 'i-alert' : 'i-check'}
                className="h-3.5 w-3.5 flex-none"
              />
              <span className="min-w-0 flex-1">
                已上传 {channelLabel(uploaded.channel)} {formatVersion(uploaded.version)}
                {uploaded.build_type ? ` · ${uploaded.build_type}` : ''}
              </span>
            </div>
            <p className="sd-p mt-1.5">
              {uploaded.channel_mismatch
                ? `这份文件走 ${channelLabel(uploaded.channel)} 通道，而服务端现在跑的是 ${channelLabel(uploaded.current_channel)}（${formatVersion(uploaded.current_version)}）—— 装上去会把通道一起切过去。`
                : `服务端现在是 ${formatVersion(uploaded.current_version)}，确认后替换并重启。`}
            </p>
            {uploaded.build_time ? (
              <p className="sd-p mt-0">文件构建时间 {uploaded.build_time}</p>
            ) : null}
          </>
        ) : progress ? (
          <>
            <div className="mb-2 flex flex-col">
              <StatRow label="状态" value={UPGRADE_STATUS_LABEL[status] ?? status} />
              <StatRow label="进度" value={`${Math.round(percent)}%`} />
            </div>
            <div
              className="lib-prog"
              role="progressbar"
              aria-valuenow={Math.round(percent)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <i
                style={{
                  width: `${percent}%`,
                  background: failed ? 'var(--color-danger)' : undefined
                }}
              />
            </div>
            {progress.current_step ? (
              <p className="sd-p mt-2 mb-0">{progress.current_step}</p>
            ) : null}
            {done ? (
              <p className="sd-p mt-1.5 mb-0">服务端正在重启，界面会短暂连不上，稍后自动恢复。</p>
            ) : null}
            {running ? (
              <p className="sd-p mt-1.5 mb-0">升级在服务端后台进行，关掉这个弹窗不会中断它。</p>
            ) : null}
          </>
        ) : checking ? (
          <div className="flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1.5 text-ui text-ink-2">
            <Icon name="i-refresh" className="h-3.5 w-3.5 flex-none animate-spin" />
            <span>正在检查服务端版本…</span>
          </div>
        ) : check ? (
          <>
            <div className="mb-2 flex flex-col">
              <StatRow
                label="当前版本"
                value={`${formatVersion(check.current_version)}${check.current_channel ? ` · ${channelLabel(check.current_channel)}` : ''}`}
              />
              <StatRow label="部署方式" value={check.current_build_type || '未知'} />
            </div>
            {list.length === 0 ? (
              <p className="sd-p mb-0">已是最新版本。</p>
            ) : (
              <>
                <div className="mb-2 flex gap-1.5" role="group" aria-label="升级通道">
                  {list.map((item, index) => (
                    <button
                      key={item.type}
                      type="button"
                      aria-pressed={selected === index}
                      className={selected === index ? 'lib-primary sm' : 'btn-soft sm'}
                      onClick={() => setSelected(index)}
                    >
                      {channelLabel(item.type)} {formatVersion(item.version)}
                    </button>
                  ))}
                </div>
                {target?.release_notes ? (
                  <div className="max-h-[30vh] overflow-y-auto whitespace-pre-wrap rounded-md bg-surface-2 p-2 text-ui leading-[1.6] text-ink-2">
                    {target.release_notes}
                  </div>
                ) : null}
                {target?.build_time ? (
                  <p className="sd-p mt-1.5 mb-0">文件构建时间 {target.build_time}</p>
                ) : null}
              </>
            )}
            {!check.is_docker ? (
              <p className="sd-p mt-1.5 mb-0">
                服务端不是 Docker
                部署：在线升级与上传都用不了，到发布页拿新版本、在服务器上替换二进制。
              </p>
            ) : null}
          </>
        ) : null}

        {/* footer：uploaded 态给「取消 / 确认升级」，其余按可用动作给钮 */}
        {uploaded ? (
          <div className="sd-f">
            <button className="btn-soft" disabled={starting} onClick={() => setUploaded(null)}>
              取消
            </button>
            <button className="btn-danger solid" disabled={starting} onClick={confirmUpload}>
              <Icon
                name={starting ? 'i-refresh' : 'i-upload'}
                className={`h-3 w-3${starting ? ' animate-spin' : ''}`}
              />
              确认升级
            </button>
          </div>
        ) : (
          <div className="sd-f">
            {/* 升级是服务端的后台任务，关掉弹窗不会中断它 —— 所以关闭永远可用，别把人锁在里面 */}
            <button className="btn-soft" onClick={onClose}>
              关闭
            </button>
            {canUpload ? (
              <button className="btn-soft" disabled={busy} onClick={() => fileRef.current?.click()}>
                <Icon
                  name="i-upload"
                  className={`h-3 w-3${uploadPercent !== null ? ' animate-spin' : ''}`}
                />
                {uploadPercent === null ? '上传升级' : `上传中 ${uploadPercent}%`}
              </button>
            ) : null}
            {canStartOnline ? (
              <button className="lib-primary" disabled={busy} onClick={startOnline}>
                <Icon
                  name={starting ? 'i-refresh' : 'i-download'}
                  className={`h-3 w-3${starting ? ' animate-spin' : ''}`}
                />
                立即升级
              </button>
            ) : null}
            {error !== null || failed ? (
              <button className="btn-soft" disabled={busy} onClick={runCheck}>
                <Icon name="i-refresh" className="h-3 w-3" />
                重新检查
              </button>
            ) : null}
          </div>
        )}

        {/* 选文件必须由点击直接触发，所以这个 input 一直挂着、只是看不见 */}
        <input ref={fileRef} type="file" hidden onChange={onFile} />
      </div>
    </div>
  )
}

export function SettingsPane({
  settings,
  update,
  onReset
}: {
  settings: Settings
  /** 立即校验 → 乐观生效 → 落盘；失败抛错，由这里回滚并提示 */
  update: (patch: Partial<Settings>) => Promise<void>
  /** 本机失败会抛错；服务端那一半的结果在返回值里（三级提示见调用点） */
  onReset: () => Promise<SettingsResetResult>
}) {
  // 账号区直接读会话真状态（原版读的是 useAuth 同一份）：身份卡显示登录账号与服务器，
  // 动作是「切换账号」（openLogin，进登录页）与「退出登录」（吊销 + 清凭据 + 回登录页）
  const authStatus = useAuth((s) => s.status)
  const username = useAuth((s) => s.username)
  const serverName = useAuth((s) => s.serverName)
  const baseUrl = useAuth((s) => s.baseUrl)
  const openLogin = useAuth((s) => s.openLogin)
  const backendVersion = useAuth((s) => s.backendVersion)
  const serverCompat = serverCompatibility(backendVersion)
  const loggedIn = authStatus === 'authenticated'
  /*
   * 免登录是纯本地播放器：导航、滚动联动与面包屑都只认这一份裁剪后的 NAV。
   * 服务端分区（音乐库整节 / 服务器缓存 / 代理 / 日志）在下面的内容区同步不渲染。
   */
  const NAV = loggedIn
    ? ALL_NAV
    : ALL_NAV.filter((n) => n.id !== 'sec-library').map((n) =>
        'sub' in n
          ? {
              ...n,
              sub: n.sub.filter(
                (s) => s.id !== 'cache-server' && s.id !== 'net-proxy' && s.id !== 'about-log'
              )
            }
          : n
      )
  // 外观分区：封面取色的当前值在 useSettings store（player-core 播放时从封面推导）
  const coverAccent = useSettings((s) => s.coverAccent)
  // 主题色取色器的记忆值不再放本地 state：settings.lastAccent 持久化在 uiSettings 里
  // （切档 / 重开设置页 / 重启应用都不丢 —— 本地 state 一重挂载就清零，块会「变没色」）
  // 自定义颜色的种子按当前明暗形态读写 —— 在亮色下调的是明亮那份，暗色同理
  const [appearanceDark, setAppearanceDark] = useState(false)
  // 「自定义颜色」折叠组的展开态（排除目录同款：整行头部点击开合）
  const [customOpen, setCustomOpen] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const resolve = () =>
      setAppearanceDark(
        settings.themeMode === 'dark' || (settings.themeMode === 'auto' && media.matches)
      )
    resolve()
    media.addEventListener('change', resolve)
    return () => media.removeEventListener('change', resolve)
  }, [settings.themeMode])
  // 文字色的记忆值不再放本地 state：持久化在 uiSettings（lastInkLight / lastInkDark），
  // 与底色记忆值、主题色 lastAccent 同一套模式 —— 本地 state 重挂载即清零，块会「变没色」
  // active 跟着滚动走（scroll-spy），activeSub 在挂了子锚点的分区里指向当前子块
  const [active, setActive] = useState<string>('sec-general')
  const [activeSub, setActiveSub] = useState<string>('')
  const [resetOpen, setResetOpen] = useState(false)
  // 三个页签各自的排除列表（EX_TAGS_INIT），增删都只动当前页签那份
  const [exTags, setExTags] = useState<string[][]>(() =>
    settings.excludedDirs.map((list) => [...list])
  )
  // 已保存基线：exTags 与它不一致即 dirty，此时折叠被锁住，必须撤销或保存才能收起
  const [exSaved, setExSaved] = useState<string[][]>(() =>
    settings.excludedDirs.map((list) => [...list])
  )
  // 排除项的**权威来源是服务端** /settings/music-path：进页拉一次覆盖上面那份；
  // 本机 uiSettings.excludedDirs 只当免登录时的展示兜底。path 原样带回去（PUT 收全量），
  // 没读到前不允许保存（否则 path='' 会把音乐根目录改空）。
  const [exMusicPath, setExMusicPath] = useState('')
  const exSavedRef = useRef(exSaved)
  exSavedRef.current = exSaved
  const [exInput, setExInput] = useState('')
  // 路径排除的目录树：勾选联动路径列表；展开状态独立记录
  const [exTreeOpen, setExTreeOpen] = useState<string[]>([])
  // 目录树的数据（懒加载）：根一层在页签展开时才拉；exTreeKids 里 null = 那一层正在拉
  const [exTreeRoot, setExTreeRoot] = useState<DirEntry[] | null>(null)
  const [exTreeRootName, setExTreeRootName] = useState('')
  const [exTreeKids, setExTreeKids] = useState<Record<string, DirEntry[] | null>>({})
  // 排除目录默认折叠：整行头部点击展开/收起（右侧只留「收起/展开」指示）
  const [exOpen, setExOpen] = useState(false)
  /* —— 缓存分区的实时状态：服务端配置与占用走 /cache-manage/*，本机占用走主进程 —— */
  const [serverStats, setServerStats] = useState<CacheStats | null>(null)
  const [serverCfg, setServerCfg] = useState<CacheConfig | null>(null)
  const [clientStats, setClientStats] = useState<LocalCacheStats | null>(null)
  // 缓存目录：草稿只在弹窗里改，保存才落值；「验证」的结论也只在弹窗里有效
  const [cacheDlgOpen, setCacheDlgOpen] = useState(false)
  const [cachePathDraft, setCachePathDraft] = useState('')
  const [cacheCheck, setCacheCheck] = useState<CacheDirCheck | null>(null)
  const [cacheChecking, setCacheChecking] = useState(false)
  // 本机缓存上限的「自定义…」弹窗：数值 + 单位，保存才落值（字节）
  const [cacheLimitOpen, setCacheLimitOpen] = useState(false)
  const [cacheLimitDraft, setCacheLimitDraft] = useState('')
  const [cacheLimitUnit, setCacheLimitUnit] = useState<'MB' | 'GB'>('GB')
  const [cacheLimitError, setCacheLimitError] = useState('')
  /* —— 网络代理的当前值（null = 尚未读到 / 未登录）与「修改」弹窗 —— */
  const [proxies, setProxies] = useState<{
    http: string | null
    github: string | null
    allow: string[] | null
  }>({ http: null, github: null, allow: null })
  const [proxyEdit, setProxyEdit] = useState<'http' | 'github' | 'allow' | null>(null)
  const [proxyDraft, setProxyDraft] = useState('')
  /* —— 关于分区：本机运行信息（版本号、许可行共用） —— */
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  /** 两个更新弹窗：客户端更新状态在 useClientUpdate，服务端升级在弹窗内部 */
  const [clientUpdateOpen, setClientUpdateOpen] = useState(false)
  const [serverUpgradeOpen, setServerUpgradeOpen] = useState(false)
  // 检测重复的下拉菜单：portal 到 body fixed 定位（.set-xscroll 横滚会裁 absolute 浮层）
  const [dupMenu, setDupMenu] = useState<{ x: number; y: number } | null>(null)
  const dupCaretRef = useRef<HTMLButtonElement | null>(null)
  const mainRef = useRef<HTMLDivElement | null>(null)
  // 滚动层已上移到 App.tsx 的 page-keep（滚动条贴视口右缘）；.set-main 只当内容列锚点
  const scrollEl = () => mainRef.current?.closest('.page-keep') as HTMLElement | null
  // 吸顶面包屑：分区顶越过内容区顶时记录该分区 id（null = 没有分区被吸住）
  const [stuckId, setStuckId] = useState<string | null>(null)
  // 点击锚点后的平滑滚动途中不跑 spy，否则高亮会跟着滚动位置闪一路
  const spyLock = useRef(false)
  const lockTimer = useRef<number | undefined>(undefined)

  // 配置从磁盘载入或被别的窗口改过之后，同步草稿基线（用户正在编辑的输入不受影响）
  useEffect(() => {
    const saved = settings.excludedDirs.map((list) => [...list])
    setExTags((draft) =>
      JSON.stringify(draft) === JSON.stringify(exSavedRef.current) ? saved : draft
    )
    setExSaved(saved)
  }, [settings.excludedDirs])
  useEffect(
    () => () => {
      window.clearTimeout(lockTimer.current)
    },
    []
  )

  // 排除目录：空值/重复拦截，添加与移除都提示「记得点保存」（原稿 addEx/bindDel 口径）
  const addEx = () => {
    const v = exInput.trim()
    if (!v) {
      notify('先输入目录名称')
      return
    }
    if (exTags[settings.exTab].includes(v)) {
      notify('「' + v + '」已经在列表里')
      return
    }
    setExTags((tabs) => tabs.map((list, i) => (i === settings.exTab ? [...list, v] : list)))
    setExInput('')
    notify('已添加「' + v + '」· 记得点保存')
  }
  const delEx = (t: string) => {
    setExTags((tabs) =>
      tabs.map((list, i) => (i === settings.exTab ? list.filter((x) => x !== t) : list))
    )
    notify('已移除「' + t + '」· 记得点保存')
  }
  // 目录树勾选：勾上 = 加入路径排除，取消 = 移出；与手动输入共用同一份列表
  const toggleTreeNode = (path: string) => {
    const has = exTags[1].includes(path)
    setExTags((tabs) =>
      tabs.map((list, i) =>
        i === 1 ? (has ? list.filter((x) => x !== path) : [...list, path]) : list
      )
    )
    notify(has ? '已移出「' + path + '」· 记得点保存' : '已加入排除「' + path + '」· 记得点保存')
  }
  const toggleTreeOpen = (path: string, hasChildren: boolean) => {
    setExTreeOpen((open) => {
      const willOpen = !open.includes(path)
      // 展开有子目录的节点时顺手把那一层拉回来（没拉过才拉）
      if (willOpen && hasChildren && exTreeKids[path] === undefined) loadExTreeKids(path)
      return willOpen ? [...open, path] : open.filter((p) => p !== path)
    })
  }

  /** 目录树根一层：进路径排除页签时才拉（树是「点开才需要」的数据）。
   *  useCallback：进下面那条 useEffect 的依赖 —— exTreeRoot 未变期间身份稳定，
   *  拉取在途中不会因重渲染反复触发（tryClient 是模块级函数，不进依赖）。 */
  const loadExTreeRoot = useCallback((): void => {
    if (exTreeRoot !== null) return
    const client = tryClient()
    if (!client) {
      setExTreeRoot([])
      return
    }
    void getDirectories(client)
      .then((res) => {
        setExTreeRoot(res.directories)
        setExTreeRootName(res.root)
      })
      .catch(() => setExTreeRoot([]))
  }, [exTreeRoot])

  const loadExTreeKids = (path: string): void => {
    setExTreeKids((map) => (map[path] !== undefined ? map : { ...map, [path]: null }))
    const client = tryClient()
    if (!client) {
      setExTreeKids((map) => ({ ...map, [path]: [] }))
      return
    }
    void getDirectories(client, path)
      .then((res) => setExTreeKids((map) => ({ ...map, [path]: res.directories })))
      .catch(() => setExTreeKids((map) => ({ ...map, [path]: [] })))
  }

  // 页签展开即拉根目录；exTreeRoot 换成 [] 后不会重复拉
  useEffect(() => {
    if (settings.exTab === 1 && exOpen) loadExTreeRoot()
  }, [settings.exTab, exOpen, loadExTreeRoot])

  // 排除配置草稿：有修改（dirty）时头部点击不收起，只能走撤销/保存
  const exDirty = JSON.stringify(exTags) !== JSON.stringify(exSaved)
  const saveEx = () => {
    const client = tryClient()
    if (!client) {
      notify('排除项保存在服务端 · 要登录服务器后才能使用')
      return
    }
    const saved = exTags.map((l) => [...l])
    // PUT 收全量配置：path 用进页读到的那份原样带回（没读到就先补读，绝不发空串
    // ——那会把音乐根目录改空）。保存成功后本机也留一份镜像，免登录时界面不至于空着。
    const ensurePath = exMusicPath
      ? Promise.resolve(exMusicPath)
      : getMusicPath(client).then((mp) => {
          setExMusicPath(mp.path)
          return mp.path
        })
    void ensurePath
      .then((musicPath) =>
        updateMusicPath(client, {
          path: musicPath,
          exclude_dirs: saved[0],
          exclude_paths: saved[1],
          auto_create_exclude_dirs: saved[2]
        })
      )
      .then(() => update({ excludedDirs: saved }))
      .then(() => {
        setExSaved(saved)
        notify('排除配置已保存 · 服务端下次扫描生效')
      })
      .catch((error: unknown) => notify('保存失败：' + errText(error)))
  }
  const revertEx = () => {
    setExTags(exSaved.map((l) => [...l]))
    notify('已撤销未保存的修改')
  }

  useEffect(() => {
    if (!resetOpen && !cacheDlgOpen && !cacheLimitOpen && !dupMenu && !proxyEdit) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setResetOpen(false)
        setCacheDlgOpen(false)
        setCacheLimitOpen(false)
        setDupMenu(null)
        setProxyEdit(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [resetOpen, cacheDlgOpen, cacheLimitOpen, dupMenu, proxyEdit])

  // 检测重复菜单：点外/任意滚动收起（fixed 定位不跟随滚动容器）
  useEffect(() => {
    if (!dupMenu) return
    const onDown = (e: MouseEvent) => {
      if (
        !dupCaretRef.current?.contains(e.target as Node) &&
        !document.querySelector('.dup-pop')?.contains(e.target as Node)
      )
        setDupMenu(null)
    }
    const onScroll = () => setDupMenu(null)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [dupMenu])

  // 统一走全局 ToastHost（顶部居中、随主题明暗、3 秒自动关 + 可手动关）。
  // 原先这里是自己一份 state + 1.8 秒定时器的底部黑色气泡（.toast），
  // 大屏/曲库那些页面早就在用 toast()，设置页是最后一块没换的。
  const notify = (msg: string) => toast(msg)

  /*
   * —— 服务端任务的实时状态：进页各读一次，在跑才轮询（口径照旧版设置页）。
   * 这些任务是**服务端的全局单例**：可能上一次会话、或另一台客户端起的还在跑，
   * 所以不能只靠「刚点过按钮」来判断在跑。
   */
  const [scan, setScan] = useState<ScanProgress | null>(null)
  const [meta, setMeta] = useState<MetadataRefreshProgress | null>(null)
  const [fpStatus, setFpStatus] = useState<FingerprintStatus | null>(null)
  const [fpProg, setFpProg] = useState<FingerprintProgress | null>(null)
  /** 一次性动作的 busy 占位（扫描 / 清理 / 备份 / 指纹…共用一颗）
      —— 按钮禁用与转圈都看它，防止连点 */
  const [act, setAct] = useState<string | null>(null)
  const [checkingDup, setCheckingDup] = useState(false)
  /** 重复检测结果弹窗：检测完成就打开（没有重复也打开，给空态说明） */
  const [dupResult, setDupResult] = useState<DuplicatesResult | null>(null)
  /** 指纹失败清单弹窗：打开即拉清单，loading 期间空表 */
  const [failedOpen, setFailedOpen] = useState(false)
  const [failedItems, setFailedItems] = useState<FailedFingerprint[]>([])
  const [failedLoading, setFailedLoading] = useState(false)

  const scanning = isScanRunning(scan?.status)
  const refreshing = isMetadataRefreshRunning(meta?.status)
  const fpRunning = fpProg?.status === 'running'
  /**
   * 后端这台机器能不能算指纹（ffmpeg 带 chromaprint）。缺了它「重试识别」「全量重算」
   * 点了也是白点 —— 原 renderer 就按这个字段禁用，别只看失败数。
   * fpStatus 还没读到时按不可用处理：宁可先灰一下，也不要让用户点进一个注定失败的动作。
   */
  const fpReady = fpStatus?.chromaprint_available === true
  /** 分母优先用任务自己的 total（「本次要算几首」），没有再退曲库总数 */
  const fpTotal = fpProg?.total || fpStatus?.total || 0
  const fpPercent =
    fpProg && fpTotal > 0 ? Math.min(100, Math.floor((fpProg.computed * 100) / fpTotal)) : 0

  /*
   * 缓存上限下拉：预设档 +（当前值不在预设里时的）自定义项 + 「自定义…」。
   * ★ 当前值必须能在选项里找到：Select 用 value 找当前项，找不到会退回第一项 ——
   *   那会把「不限制」显示成当前值，与真实配置不符。
   */
  const cacheLimitPreset = CLIENT_CACHE_MAX_OPTS.some((o) => o.value === settings.clientCacheLimit)
  const cacheLimitOptions: readonly SelectOption<number>[] = [
    ...CLIENT_CACHE_MAX_OPTS,
    ...(cacheLimitPreset
      ? []
      : [
          {
            value: settings.clientCacheLimit,
            label:
              settings.clientCacheLimit > 0
                ? `自定义 · ${formatBytes(settings.clientCacheLimit)}`
                : '不限制'
          }
        ]),
    CACHE_LIMIT_CUSTOM_OPT
  ]

  // 进页先各读一次：面板可能比任务晚到，不读就会把「明明在扫」画成空闲
  useEffect(() => {
    const client = tryClient()
    if (!client) return
    void getScanProgress(client)
      .then(setScan)
      .catch(() => undefined)
    void getMetadataRefreshProgress(client)
      .then(setMeta)
      .catch(() => undefined)
    void getFingerprintStatus(client)
      .then(setFpStatus)
      .catch(() => undefined)
    void getFingerprintProgress(client)
      .then(setFpProg)
      .catch(() => undefined)
  }, [])

  // 缓存占用与配置同理：服务端那份要会话，本机那份随时可读
  useEffect(() => {
    const client = tryClient()
    if (client) {
      void getCacheStats(client)
        .then(setServerStats)
        .catch(() => undefined)
      void getCacheConfig(client)
        .then(setServerCfg)
        .catch(() => undefined)
      // 代理三项与缓存配置同一批读：都要会话，一次带齐
      void Promise.all([getHttpProxy(client), getGithubProxy(client), getProxyAllowlist(client)])
        .then(([http, github, allow]) => setProxies({ http, github, allow }))
        .catch(() => undefined)
      // 排除项的权威来源：三份列表从服务端拉回来覆盖兜底（草稿与基线一起换）
      void getMusicPath(client)
        .then((mp) => {
          setExMusicPath(mp.path)
          const lists = [mp.exclude_dirs, mp.exclude_paths, mp.auto_create_exclude_dirs]
          if (JSON.stringify(lists) !== JSON.stringify(exSavedRef.current)) {
            setExTags(lists.map((l) => [...l]))
            setExSaved(lists)
          }
        })
        .catch(() => undefined)
    }
    void window.songloft.cache
      .stats()
      .then(setClientStats)
      .catch(() => undefined)
    void window.songloft.app
      .info()
      .then(setAppInfo)
      .catch(() => undefined)
  }, [])

  // 三路轮询各自只在「自己那件事在跑」时挂着，停下就清掉定时器
  useEffect(() => {
    if (!scanning) return
    const t = window.setInterval(() => {
      const client = tryClient()
      if (!client) return
      void getScanProgress(client)
        .then(setScan)
        .catch(() => undefined)
    }, 1200)
    return () => window.clearInterval(t)
  }, [scanning])

  useEffect(() => {
    if (!refreshing) return
    const t = window.setInterval(() => {
      const client = tryClient()
      if (!client) return
      void getMetadataRefreshProgress(client)
        .then(setMeta)
        .catch(() => undefined)
    }, 2000)
    return () => window.clearInterval(t)
  }, [refreshing])

  useEffect(() => {
    if (!fpRunning) return
    const t = window.setInterval(() => {
      const client = tryClient()
      if (!client) return
      void getFingerprintProgress(client)
        .then((next) => {
          setFpProg(next)
          // 轮询是唯一知道「跑完了」的地方：看到非 running 就把统计重读一次，
          // 否则「已算 N」会停在任务开始前的旧数字
          if (next.status !== 'running') {
            const c = tryClient()
            if (c)
              void getFingerprintStatus(c)
                .then(setFpStatus)
                .catch(() => undefined)
          }
        })
        .catch(() => undefined)
    }, 1500)
    return () => window.clearInterval(t)
  }, [fpRunning])

  /** 服务端一次性动作的统一跑法：登录守卫 → busy 占位 → 成功/失败都落进提示 */
  const runServer = async (
    key: string,
    action: (client: ApiClient) => Promise<string>
  ): Promise<void> => {
    const client = tryClient()
    if (!client) {
      notify('这一项要登录服务器后才能使用')
      return
    }
    setAct(key)
    try {
      notify(await action(client))
    } catch (error) {
      notify('操作失败：' + errText(error))
    } finally {
      setAct(null)
    }
  }

  const rescan = (reimport: boolean) => {
    void runServer(reimport ? 'force' : 'scan', async (client) => {
      await startScan(client, reimport)
      // 扫完要同步各处的曲库副本：守望交给 useLibrary（它一直跟到任务结束）
      useLibrary.getState().watchTasks()
      setScan(await getScanProgress(client))
      return reimport ? '已提交全量扫描 · 会重读已入库文件的元数据' : '已提交重新扫描 · 只扫新文件'
    })
  }

  const refreshMeta = () => {
    void runServer('refresh', async (client) => {
      await startMetadataRefresh(client)
      useLibrary.getState().watchTasks()
      setMeta(await getMetadataRefreshProgress(client))
      return '已开始刷新元数据（后台进行）'
    })
  }

  const cleanMissing = () => {
    void runServer('clean', async (client) => {
      const result = await cleanMissingSongs(client)
      if (result.total === 0) return '没有需要清理的记录'
      // 删掉记录也是曲库变了：列表、歌单计数、统计那几处副本要跟上
      useLibrary.getState().invalidate()
      return `清理完成：共 ${result.total} 条（文件不存在 ${result.file_not_found}，在排除目录 ${result.in_excluded_dir}）`
    })
  }

  /** 检测重复：后端要逐首比对指纹，慢，所以按钮上给转圈；结果进弹窗逐组列出 */
  const checkDup = () => {
    if (checkingDup) return
    const client = tryClient()
    if (!client) {
      notify('这一项要登录服务器后才能使用')
      return
    }
    setCheckingDup(true)
    void findDuplicates(client)
      .then(setDupResult)
      .catch((error: unknown) => notify('检测失败：' + errText(error)))
      .finally(() => setCheckingDup(false))
  }

  /**
   * 进度 + 统计一起读：任务已经不在跑（刚起跑就收工 / 刚中断）时顺手刷新统计 ——
   * 否则「已算 N / 失败 N」会停在动手之前的旧数字，而轮询此刻已经停了。
   */
  const syncFingerprint = async (client: ApiClient): Promise<void> => {
    const next = await getFingerprintProgress(client)
    setFpProg(next)
    if (next.status !== 'running') setFpStatus(await getFingerprintStatus(client))
  }

  /** 触发一轮指纹计算并立刻把进度接上（重试 / 全量共用） */
  const startFingerprint = (options: { retryFailed?: boolean; recomputeAll?: boolean }) => {
    void runServer('fp', async (client) => {
      await computeFingerprints(client, options)
      await syncFingerprint(client)
      return options.recomputeAll
        ? '已开始全量重算 · 重建全部指纹，耗时长'
        : '已开始重试识别 · 只处理上次识别失败的曲目'
    })
  }

  /** 全量重算会清空已有指纹，先说清后果再动手 */
  const recomputeAll = () => {
    if (!tryClient()) {
      notify('这一项要登录服务器后才能使用')
      return
    }
    const total = fpStatus?.total ?? 0
    if (!window.confirm(`清空并重算全部 ${total} 首的指纹？期间检测结果不可用，耗时可能很长。`))
      return
    startFingerprint({ recomputeAll: true })
  }

  /** 失败清单：弹窗逐条列原因，弹窗里的「重试这些歌曲」接 retryFailed 重算 */
  const showFailedFp = () => {
    const client = tryClient()
    if (!client) {
      notify('这一项要登录服务器后才能使用')
      return
    }
    setFailedOpen(true)
    setFailedLoading(true)
    void getFailedFingerprints(client)
      .then(setFailedItems)
      .catch((error: unknown) => {
        // 读不到 ≠ 没有失败：关掉弹窗如实说，别让空清单冒充「全部算出来了」
        setFailedOpen(false)
        notify('读取失败清单失败：' + errText(error))
      })
      .finally(() => setFailedLoading(false))
  }

  /** 弹窗里的「重试这些歌曲」：清掉失败标记重算（computeFingerprints retryFailed） */
  const retryFailedFp = () => {
    setFailedOpen(false)
    startFingerprint({ retryFailed: true })
  }

  /**
   * 中断指纹计算：后端把运行态置 cancelled，不保证立刻停 —— 下一帧轮询读到非 running
   * 才会把按钮区换回来，所以这里只负责发请求 + 把进度读回来（同 startFingerprint）。
   */
  const cancelFp = () => {
    void runServer('fp-cancel', async (client) => {
      await cancelFingerprintCompute(client)
      await syncFingerprint(client)
      return '已请求中断指纹计算'
    })
  }

  const exportPlaylistsToFile = () => {
    void runServer('export', async (client) => {
      const data = await exportPlaylists(client)
      // 端点说明这份备份是「序列化好的 JSON」：字符串直接写盘，对象才需要 stringify
      const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
      const saved = await window.songloft.files.save(`songloft-playlists-${dateStamp()}.json`, text)
      return saved.saved ? '歌单备份已导出' : '已取消导出'
    })
  }

  const importPlaylistsFromFile = () => {
    void runServer('import', async (client) => {
      const file = await window.songloft.files.open()
      if (!file) return '已取消导入'
      const result = await importPlaylists(client, file.name, file.contents)
      // 导入改了歌单数据：侧栏那份副本跟一遍
      useLibrary.getState().invalidate()
      return `导入完成：新建 ${result.playlists_created} · 合并 ${result.playlists_merged} · 匹配 ${result.songs_matched} 首`
    })
  }

  /*
   * —— 缓存分区 ——
   * 服务端那份走 /cache-manage/*（要会话）；本机那份走主进程的 cache 桥（与会话无关）。
   */
  const loadServerCache = (): void => {
    const client = tryClient()
    if (!client) {
      setServerStats(null)
      setServerCfg(null)
      return
    }
    void getCacheStats(client)
      .then(setServerStats)
      .catch(() => undefined)
    void getCacheConfig(client)
      .then(setServerCfg)
      .catch(() => undefined)
  }

  // 服务端缓存配置写入：PUT 收完整配置，写完回读，界面永远显示真正落下的值
  const writeCacheConfig = (
    patch: Partial<{
      max_size: number
      cache_dir: string
      transcode_format: string
      transcode_quality: string
    }>,
    done: string
  ): void => {
    void runServer('cache-cfg', async (client) => {
      const current = serverCfg
      if (!current) throw new Error('尚未读到缓存配置，请刷新后重试')
      await updateCacheConfig(client, {
        max_size: patch.max_size ?? current.max_size,
        cache_dir: patch.cache_dir ?? current.cache_dir,
        transcode_format: patch.transcode_format ?? current.transcode_format,
        transcode_quality: patch.transcode_quality ?? current.transcode_quality
      })
      setServerCfg(await getCacheConfig(client))
      setServerStats(await getCacheStats(client))
      return done
    })
  }

  const cleanServerCache = (): void => {
    const client = tryClient()
    if (!client) {
      notify('这一项要登录服务器后才能使用')
      return
    }
    const used = serverStats?.total_size ?? 0
    if (
      !window.confirm(
        `清理全部服务端缓存（约 ${formatBytes(used)}）？曲库、歌单与播放记录不受影响。`
      )
    )
      return
    void runServer('cache-clean', async (c) => {
      await cleanCache(c)
      setServerStats(await getCacheStats(c))
      return '服务端缓存已清理 · 下次播放重新拉取'
    })
  }

  const cleanClientCache = (): void => {
    void window.songloft.cache
      .stats()
      .then(async (stats) => {
        if (
          !window.confirm(
            `清理本机缓存（约 ${formatBytes(stats.size)}）？封面图与接口响应之后要重新从服务器拉取。`
          )
        )
          return
        const next = await window.songloft.cache.clear()
        setClientStats(next)
        const freed = stats.size - next.size
        notify(freed > 0 ? `已清理本机缓存 · 释放 ${formatBytes(freed)}` : '已清理本机缓存')
      })
      .catch((error: unknown) => notify('清理失败：' + errText(error)))
  }

  /*
   * 本机缓存上限的「自定义…」：下拉里选中它只开弹窗，不动值。
   * 预填当前值（≥1 GB 用 GB，否则 MB），保存时按 MB 取整后落字节。
   */
  const openCacheLimit = (): void => {
    const bytes = settings.clientCacheLimit > 0 ? settings.clientCacheLimit : 5 * 1024 ** 3
    const useGb = bytes >= 1024 ** 3
    setCacheLimitUnit(useGb ? 'GB' : 'MB')
    setCacheLimitDraft(String(+(bytes / (useGb ? 1024 ** 3 : 1024 ** 2)).toFixed(2)))
    setCacheLimitError('')
    setCacheLimitOpen(true)
  }

  const saveCacheLimit = (): void => {
    const bytes = parseCacheLimit(cacheLimitDraft, cacheLimitUnit)
    if (bytes === null) {
      // 不关弹窗：让用户就地改，别把刚输入的数字吞掉
      setCacheLimitError(
        `请输入 ${formatBytes(CLIENT_CACHE_LIMIT_MIN)} – ${formatBytes(CLIENT_CACHE_LIMIT_MAX)} 之间的数值`
      )
      return
    }
    setCacheLimitOpen(false)
    void update({ clientCacheLimit: bytes })
      .then(() => notify(`缓存上限已设为 ${formatBytes(bytes)} · 重启应用后生效`))
      .catch((error: unknown) => notify('保存失败：' + errText(error)))
  }

  /** 缓存目录弹窗里的「验证」：只问后端这个目录能不能用，不动配置 */
  const verifyCachePath = (): void => {
    const client = tryClient()
    if (!client) {
      notify('这一项要登录服务器后才能使用')
      return
    }
    const target = cachePathDraft.trim()
    if (!target) {
      notify('留空 = 使用后端默认目录')
      return
    }
    setCacheChecking(true)
    void validateCacheDir(client, target)
      .then(setCacheCheck)
      .catch((error: unknown) =>
        setCacheCheck({
          valid: false,
          created: false,
          total_size: 0,
          free_size: 0,
          error: errText(error)
        })
      )
      .finally(() => setCacheChecking(false))
  }

  /*
   * —— 网络代理：三个「修改」都走弹窗，保存后回读当前值 ——
   * 白名单按行拆：空行与首尾空白丢弃，这是后端语义里「一条一条放行」的自然写法。
   */
  const openProxyEdit = (kind: 'http' | 'github' | 'allow'): void => {
    setProxyDraft(
      kind === 'http'
        ? (proxies.http ?? '')
        : kind === 'github'
          ? (proxies.github ?? '')
          : (proxies.allow ?? []).join('\n')
    )
    setProxyEdit(kind)
  }

  const saveProxy = (): void => {
    const kind = proxyEdit
    if (!kind) return
    void runServer('proxy', async (client) => {
      if (kind === 'http') {
        const value = proxyDraft.trim()
        await setHttpProxy(client, value)
        setProxies((p) => ({ ...p, http: value }))
        return value ? 'HTTP 代理已保存 · 后端外链访问走新地址' : '已清空 HTTP 代理 · 外链直连'
      }
      if (kind === 'github') {
        const value = proxyDraft.trim()
        await setGithubProxy(client, value)
        setProxies((p) => ({ ...p, github: value }))
        return value ? 'GitHub 加速代理已保存 · 仅检查更新时使用' : '已清空 GitHub 加速代理'
      }
      const list = proxyDraft
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
      await setProxyAllowlist(client, list)
      setProxies((p) => ({ ...p, allow: list }))
      return list.length > 0
        ? `私网代理白名单已保存 · 放行 ${list.length} 条`
        : '已清空白名单 · 恢复默认 SSRF 防护'
    }).then(() => setProxyEdit(null))
  }

  /*
   * —— 关于分区：两个「检查更新」+ 导出日志 ——
   * 都改为打开弹窗：客户端更新的查/下/装状态在 useClientUpdate（弹窗是观察窗），
   * 服务端升级的检查/在线升级/上传二进制/进度盯梢在 UpgradeModal 内部。
   */
  const openServerUpgrade = (): void => {
    const client = tryClient()
    if (!client) {
      notify('这一项要登录服务器后才能使用')
      return
    }
    setServerUpgradeOpen(true)
  }

  const exportLogs = (): void => {
    void runServer('log-export', async (client) => {
      const text = await exportServerLogs(client)
      const saved = await window.songloft.files.save(
        `songloft-backend-logs-${dateStamp().replace(/-/g, '')}.log`,
        text
      )
      return saved.saved ? '后端日志已导出（已逐行脱敏）' : '已取消导出'
    })
  }

  // 缓存目录保存：留空 = 回后端默认；写的是服务端 /cache-manage/config，不是本机偏好
  const saveCachePath = (): void => {
    writeCacheConfig(
      { cache_dir: cachePathDraft.trim() },
      cachePathDraft.trim()
        ? '缓存目录已保存 · 新目录从下次落盘开始使用'
        : '已保存 · 使用后端默认目录'
    )
    setCacheDlgOpen(false)
  }

  const set =
    <K extends keyof Settings>(key: K) =>
    (value: Settings[K]) => {
      // 乐观更新由 update 内部做；这里只负责把失败反馈给用户（值已经被回滚）
      void update({ [key]: value } as Partial<Settings>).catch((error: unknown) =>
        notify('保存失败：' + errText(error))
      )
    }

  // 吸顶标题行右端的「当前子分类」：spy 的 activeSub 反查 label，仅当前分区显示
  const secNow = (id: string) => {
    if (active !== id) return undefined
    const n = NAV.find((x) => x.id === id)
    if (!n || !('sub' in n)) return undefined
    return n.sub.find((s) => s.id === activeSub)?.label
  }

  // 面包屑条的内容源：吸住的主分区 + 它自己的当前子分类
  //（activeSub 必须能在该分区的 sub 里反查到才显示，避免滚动换页瞬间串到别的分区的子级）
  const stuckNav = stuckId ? NAV.find((n) => n.id === stuckId) : undefined
  const crumbSub =
    stuckNav && 'sub' in stuckNav ? stuckNav.sub.find((s) => s.id === activeSub)?.label : undefined

  // 锚点导航：高亮立即到位，再平滑滚动（滚的是 page-keep，算矩形差值最可靠）；
  // 子锚点从 NAV 反查所属父分区，命中即视为点了子项
  const go = (id: string) => {
    const parent = NAV.find((n) => 'sub' in n && n.sub.some((s) => s.id === id))
    setActive(parent ? parent.id : id)
    setActiveSub(parent ? id : '')
    spyLock.current = true
    window.clearTimeout(lockTimer.current)
    lockTimer.current = window.setTimeout(() => {
      spyLock.current = false
    }, 800)
    const sc = scrollEl()
    const el = document.getElementById(id)
    if (sc && el) {
      sc.scrollTo({
        top: sc.scrollTop + el.getBoundingClientRect().top - sc.getBoundingClientRect().top,
        behavior: 'smooth'
      })
    }
  }

  // 滚动联动：吸顶判定与高亮联动解耦——分区顶越过内容区顶即算吸住（1px 阈值防抖），
  // 点锚点平滑滚动途中（spyLock）也实时更新，面包屑条不滞后；探针落在滚动区顶部
  // 往下 72px 处，取最后一个已越线的 section 得出高亮；命中的分区若挂了子锚点，
  // 再对子块求一遍，得出子锚点高亮
  const spy = () => {
    const sc = scrollEl()
    if (!sc) return
    const mainTop = sc.getBoundingClientRect().top
    let stuck: string | null = null
    for (const n of NAV) {
      const el = document.getElementById(n.id)
      if (el && el.getBoundingClientRect().top - mainTop < -1) stuck = n.id
    }
    setStuckId(stuck)
    if (spyLock.current) return
    const probe = mainTop + 72
    let cur: string = NAV[0].id
    let sub = ''
    for (const n of NAV) {
      const el = document.getElementById(n.id)
      if (el && el.getBoundingClientRect().top <= probe) cur = n.id
    }
    const curNav = NAV.find((n) => n.id === cur)
    if (curNav && 'sub' in curNav) {
      for (const s of curNav.sub) {
        const el = document.getElementById(s.id)
        if (el && el.getBoundingClientRect().top <= probe) sub = s.id
      }
    }
    setActive(cur)
    setActiveSub(sub)
  }

  // 滚动层在 page-keep 上（不在 .set-main 上），原生监听它才收得到滚动事件。
  // 用 ref 转发到最新 spy，避免每次 render 都重挂监听。
  const spyRef = useRef(spy)
  spyRef.current = spy
  useEffect(() => {
    const sc = scrollEl()
    if (!sc) return
    const handler = () => spyRef.current()
    sc.addEventListener('scroll', handler, { passive: true })
    handler()
    return () => sc.removeEventListener('scroll', handler)
  }, [])

  /** 目录树的一层：根或任一展开节点的子目录（children 在展开时才拉，勾选与手动输入共用同一份路径列表） */
  const renderTreeNodes = (entries: DirEntry[], depth: number): ReactNode =>
    entries.map((node) => (
      <Fragment key={node.path}>
        <div className={`ex-tree-node${depth > 0 ? ' is-child' : ''}`}>
          {node.has_children ? (
            <button
              className={`ex-tree-caret${exTreeOpen.includes(node.path) ? ' open' : ''}`}
              aria-label={
                exTreeOpen.includes(node.path) ? `收起 ${node.name}` : `展开 ${node.name}`
              }
              onClick={() => toggleTreeOpen(node.path, true)}
            >
              <Icon name="i-chev-down" className="h-3 w-3" />
            </button>
          ) : (
            <span className="ex-tree-caret" />
          )}
          <label className="ex-tree-label">
            <input
              type="checkbox"
              checked={exTags[1].includes(node.path)}
              onChange={() => toggleTreeNode(node.path)}
            />
            {node.name}
          </label>
        </div>
        {node.has_children && exTreeOpen.includes(node.path) ? (
          exTreeKids[node.path] ? (
            renderTreeNodes(exTreeKids[node.path] as DirEntry[], depth + 1)
          ) : (
            <div className="ex-tree-node is-child">正在读取子目录…</div>
          )
        ) : null}
      </Fragment>
    ))

  return (
    <div className="content on flex min-h-full min-w-0 relative" data-pane="settings">
      {/* 设置页嵌入内容区：与首页同一套「页头 + 内容体」结构（外层 .content 包装类提供内边距与段距）；
          左导航与右栏内容一起随 page-keep 整页滚动（.set-main 只当内容列锚点，规则见 theme.css）。
          登录状态已移到顶栏头像菜单（WinTopBar），页头只剩标题 */}
      <div className="set-head flex flex-none items-center">
        <div className="text-ink text-head font-bold tracking-[.2px]">设置</div>
      </div>
      <div id="page-settings" className="set-page relative flex flex-1">
        {/* 轻量导航：不再复刻播放器侧边栏的底色和边框（那根是它的），只在右栏画分隔线；
            主项 11px/中粗 + 图标，子项 10px/常规 + 树形引导线，层级一眼可分 */}
        <div className="set-nav [&_.n.sub]:font-normal [&_.n.sub]:text-label [&_.n.sub]:text-ink-2 [&_.n.active]:bg-accent-soft [&_.n.active]:text-accent [&_.n.active]:font-semibold [&_.n:not(.active):hover]:bg-surface-2 [&_.n:not(.active):hover]:text-ink [&_.n]:font-medium [&_.n]:transition-colors [&_.n]:duration-150 [&_.n]:items-center [&_.n]:text-ink [&_.n]:flex [&_.n]:text-ui [&_.n]:gap-2 [&_.n]:px-2.5 [&_.n]:py-[7px] [&_.n]:rounded-md [&_.n_.icon]:h-3.5 [&_.n_.icon]:w-3.5 flex flex-col flex-none pr-2 sticky top-0 self-start w-[124px]">
          {/* 子锚点变多后导航可能超高：锚点列表自己滚（细滚动条） */}
          <nav
            className="mt-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:thin]"
            aria-label="设置分区"
          >
            {NAV.map((n) => (
              <Fragment key={n.id}>
                <button
                  className={`n${active === n.id ? ' active' : ''}`}
                  aria-current={active === n.id ? 'true' : undefined}
                  aria-expanded={'sub' in n ? active === n.id : undefined}
                  onClick={() => go(n.id)}
                >
                  <Icon name={n.icon} />
                  {n.label}
                </button>
                {'sub' in n && n.sub ? (
                  /* 子锚点跟随父级高亮展开：滚动联动进入该分区才展开，滚走即收起 */
                  <div className={`nav-sub${active === n.id ? ' open' : ''}`}>
                    <div>
                      {n.sub.map((s) => (
                        <button
                          key={s.id}
                          className={`n sub${activeSub === s.id ? ' active' : ''}`}
                          aria-current={activeSub === s.id ? 'true' : undefined}
                          onClick={() => go(s.id)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </Fragment>
            ))}
          </nav>
        </div>

        {/* 单页长滚动：七个分区常驻堆叠，左栏锚点定位；h4 样式沿用容器级任意变体。
            border-l 是导航与内容之间唯一的分隔（导航自身不再带底色和边框） */}
        {/* h4 下间距走 theme.css 的 padding-bottom；吸顶已移交给 .set-bar 面包屑条，
            标题本身不再 sticky，滚动时跟着内容滚走 */}
        <div
          ref={mainRef}
          className="set-main border-line border-l [&_h4]:text-ink [&_h4]:text-title [&_h4]:font-bold [&_h4]:tracking-[.2px] min-w-0 flex-1 pl-4 pr-1.5 pb-0.5"
        >
          {/* 吸顶面包屑放进滚动内容顶部，sticky top-0 对 page-keep 生效；
              aria-hidden：分区与子分类信息左栏导航高亮已有，读屏不必念两遍 */}
          {stuckNav ? (
            <div className="set-bar" aria-hidden="true">
              <span className="crumb">{stuckNav.label}</span>
              {crumbSub ? (
                <>
                  <span className="crumb-sep">›</span>
                  <span className="crumb-cur">{crumbSub}</span>
                </>
              ) : null}
            </div>
          ) : null}

          {/* 横向滚动兜底层：只包各分区，.set-bar 留在它外面 —— 这一层在窄窗才
              开 overflow-x，而任何 overflow 非 visible 的元素都会成为最近滚动容器，
              面包屑若落在里面就会丢掉 page-keep 的 sticky（见 theme.css 的 .set-main 段） */}
          <div className="set-xscroll">
            <section id="sec-general" className="set-pane on mb-8" aria-label="常规">
              <SecTitle label="常规" />
              {/* 登录状态（常规第一项）：身份信息在左、账号操作在右；
                不用 Row 组件——标题位是身份卡而非纯文字，但沿用 .set-row 的节奏 */}
              <div className="set-row">
                <div className="sr-head">
                  {loggedIn ? (
                    <>
                      <span className="acct-id">
                        <span className="ua-av">{(username ?? '?').charAt(0).toUpperCase()}</span>
                        <span className="ua-tx">
                          <b>{username || '已登录'}</b>
                          <i>{serverName || baseUrl || ''}</i>
                        </span>
                        <i className="ua-tag">已登录</i>
                      </span>
                      <span className="sr-ctl">
                        <button
                          className="btn-soft sm"
                          onClick={() => {
                            openLogin()
                            notify('已回到登录页 · 本机凭据仍在')
                          }}
                        >
                          切换账号
                        </button>
                        <button
                          className="btn-danger sm"
                          onClick={() => {
                            void useAuth.getState().logout()
                            notify('已退出登录 · 本机令牌已作废')
                          }}
                        >
                          退出登录
                        </button>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="acct-id">
                        <span className="ua-av mute">
                          <Icon name="i-user" className="h-3 w-3" />
                        </span>
                        <span className="ua-tx">
                          <b>本地模式</b>
                          <i>未登录 · 仅播放本机曲库</i>
                        </span>
                        <i className="ua-tag mute">未登录</i>
                      </span>
                      <span className="sr-ctl">
                        <button className="lib-primary sm" onClick={() => openLogin()}>
                          登录
                        </button>
                      </span>
                    </>
                  )}
                </div>
                <span className="sr-sub">
                  {loggedIn
                    ? '已登录服务器 · 曲库、歌单与缓存跟随这个账号'
                    : '登录后曲库与歌单跟随账号；本地模式下与账号无关的设置照常生效'}
                </span>
              </div>
              <Row title="隐藏程序名" sub="隐藏程序左上角的‘SONGLOFT’">
                <Toggle on={settings.hideBrandName} onChange={set('hideBrandName')} />
              </Row>
              <Row title="关闭窗口时最小化到托盘" sub="开启后窗口不会退出，托盘图标继续控制播放">
                <Toggle on={settings.trayIcon} onChange={set('trayIcon')} />
              </Row>
              <Row
                title="迷你播放器置顶"
                sub="切成迷你条时浮在其他窗口上层；Wayland 原生会话不支持置顶，需以 X11 后端启动"
              >
                <Toggle on={settings.miniAlwaysOnTop} onChange={set('miniAlwaysOnTop')} />
              </Row>
              <div className="set-danger">
                <div>
                  <b>恢复默认设置</b>
                  <span>
                    所有页面的选项回到初始值
                    <br />
                    不影响登录、令牌、曲库与歌单
                  </span>
                </div>
                <button className="btn-danger sm" onClick={() => setResetOpen(true)}>
                  恢复默认
                </button>
              </div>
            </section>

            <section id="sec-appearance" className="set-pane on mb-8" aria-label="外观">
              <SecTitle label="外观" />
              <Row title="主题模式" sub="跟随系统时随系统的浅色 / 深色偏好实时切换">
                <div className="sr-ctl">
                  <div className={MODE_SEG} role="group" aria-label="主题模式">
                    {MODE_OPTS.map((m) => (
                      <button
                        key={m.id}
                        className={settings.themeMode === m.id ? 'active' : ''}
                        onClick={() => set('themeMode')(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </Row>
              {/* 皮肤卡：与原「换肤」浮层同一套 theme-card / tp-* 样式（theme.css）。
                宽屏一行 3 张（6 卡正好 2 行，卡宽与原双列几乎一致），容器不够 520px 时
                回落双列——两档由容器查询裁决，跟随设置页实际内容宽（侧栏折叠 / 窗口缩放都算）。
                「配色皮肤」信息行已删——卡片自带名字与勾选态，标题行是冗余的。 */}
              <div className="@container mx-auto w-full max-w-[520px]">
                <div className="theme-grid grid gap-2.5 w-full max-w-full grid-cols-[1fr_1fr] @min-[520px]:grid-cols-[1fr_1fr_1fr]">
                  {themes.map((t) => (
                    <div
                      key={t.id}
                      className={`theme-card${settings.theme === t.id ? ' active' : ''}`}
                      onClick={() => set('theme')(t.id)}
                    >
                      <div className={`tp tp-${t.id}${settings.themeMode === 'dark' ? ' dk' : ''}`}>
                        <div className="tp-top">
                          <i></i>
                          <i></i>
                          <i></i>
                        </div>
                        <div className="tp-bd">
                          <div className="tp-side">
                            <i></i>
                            <i></i>
                            <i></i>
                          </div>
                          <div className="tp-main">
                            <div className="tp-head">
                              <i className="tp-cv"></i>
                              <span className="tp-tx">
                                <i></i>
                                <i></i>
                              </span>
                            </div>
                            <i className="tp-prog">
                              <i></i>
                            </i>
                            <i className="tp-line"></i>
                            <i className="tp-line s"></i>
                          </div>
                        </div>
                      </div>
                      <div className="tn">
                        {t.label}
                        <Icon name="i-check" className="check" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {/* 自定义颜色：在所选皮肤之上覆盖主题色 / 底色 / 文字色（明暗各存一份），
                其余层级色由 useSettings 用 color-mix 从生效值派生；留空跟随主题 */}
              <Row
                title="自定义颜色"
                sub="在所选皮肤之上覆盖主题色、底色与文字色，其余层级色自动协调；留空跟随主题"
                onHeaderClick={() => setCustomOpen((v) => !v)}
              >
                <span className="sr-ctl">
                  <span className="sr-val">{customOpen ? '收起' : '展开'}</span>
                </span>
              </Row>
              {customOpen ? (
                <>
                  {/* 主题色：跟随主题 / 跟随封面 / 自定义三态（互斥 segment）；
                    取色器块并排在 segment 右侧，选中/虚线态与底色、文字色的自定义块同构 */}
                  <Row
                    title="主题色"
                    sub={
                      settings.accentFromCover
                        ? coverAccent
                          ? `当前由封面推导：${coverAccent} —— 换歌时界面色调平滑过渡`
                          : '播放时从封面提取主色，让界面色调跟着专辑走'
                        : settings.accent === ''
                          ? '跟随主题自带的那套强调色'
                          : `当前指定：${settings.accent}`
                    }
                  >
                    <div className="sr-ctl flex items-center gap-1.5">
                      <div className={MODE_SEG} role="group" aria-label="主题色">
                        <button
                          className={
                            !settings.accentFromCover && settings.accent === '' ? 'active' : ''
                          }
                          onClick={() => {
                            set('accentFromCover')(false)
                            set('accent')('')
                          }}
                        >
                          跟随主题
                        </button>
                        <button
                          className={settings.accentFromCover ? 'active' : ''}
                          onClick={() => set('accentFromCover')(true)}
                        >
                          跟随封面
                        </button>
                        <button
                          className={
                            !settings.accentFromCover && settings.accent !== '' ? 'active' : ''
                          }
                          onClick={() => {
                            set('accentFromCover')(false)
                            if (settings.accent === '') {
                              // 回填记忆值时**必须同时落 lastAccent**：只写 accent 的话，
                              // 切到跟随主题/封面时 accent 被清、记忆值还是空 —— 块当场掉色。
                              // 记忆值也没有时回落**当前皮肤的主色**（而不是写死的暮紫），
                              // 这样从「跟随主题」进自定义的起点色与界面当前观感一致
                              const value =
                                settings.lastAccent || cssVar('--color-accent') || '#7c5cff'
                              set('lastAccent')(value)
                              set('accent')(value)
                            } else if (settings.lastAccent === '') {
                              // 历史配置里 accent 有值而记忆值缺失（lastAccent 之前不存在）：
                              // 补记一次，切档才不掉色
                              set('lastAccent')(settings.accent)
                            }
                          }}
                        >
                          自定义
                        </button>
                      </div>
                      {(() => {
                        const isCustom = !settings.accentFromCover && settings.accent !== ''
                        return (
                          <label
                            className="relative flex h-[26px] w-[26px] flex-none cursor-pointer items-center justify-center overflow-hidden rounded-card shadow-[0_0_0_1px_rgba(0,0,0,.06),0_2px_6px_rgba(0,0,0,.28)]"
                            title="自定义主题色"
                          >
                            {/* 常显最近一次自定义的色（settings.lastAccent，持久化）：切到
                              跟随主题 / 跟随封面也不掉色；无历史色值时为纯透明块（仍可点） */}
                            <span
                              className="pointer-events-none absolute inset-0"
                              style={{
                                background:
                                  settings.lastAccent ||
                                  (isCustom ? settings.accent : cssVar('--color-accent'))
                              }}
                            />
                            <input
                              type="color"
                              aria-label="自定义主题色"
                              value={settings.lastAccent || settings.accent || '#7c5cff'}
                              onChange={(event) => {
                                set('lastAccent')(event.target.value)
                                set('accentFromCover')(false)
                                set('accent')(event.target.value)
                              }}
                              /* cursor 用 inline 兜底：opacity-0 的原生 color input 上，
                               cursor-pointer 类在本机 Chromium 下实测不生效（text 光标） */
                              style={{ cursor: 'pointer' }}
                              className="pointer-events-auto absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            />
                          </label>
                        )
                      })()}
                    </div>
                  </Row>
                  {/* 底色：只给「跟随主题 + 自定义」两态；亮暗形态各自的种子 */}
                  <Row
                    title="底色"
                    sub={`面板底色；次级底 / 舞台底 / 边线自动派生 · 正在调整${appearanceDark ? '暗黑' : '明亮'}形态`}
                  >
                    <div className="sr-ctl flex items-center gap-1.5">
                      {(() => {
                        const seed = appearanceDark ? settings.surfaceDark : settings.surfaceLight
                        const remembered = appearanceDark
                          ? settings.lastSurfaceDark
                          : settings.lastSurfaceLight
                        const write = (v: string) =>
                          appearanceDark ? set('surfaceDark')(v) : set('surfaceLight')(v)
                        const writeLast = (v: string) =>
                          appearanceDark ? set('lastSurfaceDark')(v) : set('lastSurfaceLight')(v)
                        const isCustom = seed !== ''
                        return (
                          <>
                            <div className={MODE_SEG} role="group" aria-label="底色">
                              <button
                                className={seed === '' ? 'active' : ''}
                                onClick={() => write('')}
                              >
                                跟随主题
                              </button>
                              <button
                                className={isCustom ? 'active' : ''}
                                onClick={() => {
                                  if (!isCustom) {
                                    // 回填记忆值时同时落记忆字段（同主题色 lastAccent 的教训：
                                    // 只写种子不写记忆，切回「跟随主题」就掉色）；记忆值也没有
                                    // 时回落当前皮肤的底色，起点色与界面观感一致
                                    const value =
                                      remembered || cssVar('--color-surface') || '#ffffff'
                                    writeLast(value)
                                    write(value)
                                  } else if (remembered === '') {
                                    // 旧配置迁移：种子有值而记忆值缺失 → 补记（主进程读盘也兜一层）
                                    writeLast(seed)
                                  }
                                }}
                              >
                                自定义
                              </button>
                            </div>
                            <label
                              className="relative flex h-[26px] w-[26px] flex-none cursor-pointer items-center justify-center overflow-hidden rounded-card shadow-[0_0_0_1px_rgba(0,0,0,.06),0_2px_6px_rgba(0,0,0,.28)]"
                              title="自定义底色"
                            >
                              <span
                                className="pointer-events-none absolute inset-0"
                                style={{
                                  background:
                                    remembered || (isCustom ? seed : cssVar('--color-surface'))
                                }}
                              />
                              <input
                                type="color"
                                aria-label="自定义底色"
                                value={remembered || seed || '#ffffff'}
                                onChange={(event) => {
                                  writeLast(event.target.value)
                                  write(event.target.value)
                                }}
                                style={{ cursor: 'pointer' }}
                                className="pointer-events-auto absolute inset-0 h-full w-full cursor-pointer opacity-0"
                              />
                            </label>
                          </>
                        )
                      })()}
                    </div>
                  </Row>
                  {/* 文字色：与底色同构（跟随主题 + 自定义两态）；次级 / 弱文字自动派生 */}
                  <Row
                    title="文字色"
                    sub={`主文字色；次级 / 弱文字自动派生 · 正在调整${appearanceDark ? '暗黑' : '明亮'}形态`}
                  >
                    <div className="sr-ctl flex items-center gap-1.5">
                      {(() => {
                        const seed = appearanceDark ? settings.inkDark : settings.inkLight
                        const remembered = appearanceDark
                          ? settings.lastInkDark
                          : settings.lastInkLight
                        const write = (v: string) =>
                          appearanceDark ? set('inkDark')(v) : set('inkLight')(v)
                        const writeLast = (v: string) =>
                          appearanceDark ? set('lastInkDark')(v) : set('lastInkLight')(v)
                        const isCustom = seed !== ''
                        return (
                          <>
                            <div className={MODE_SEG} role="group" aria-label="文字色">
                              <button
                                className={seed === '' ? 'active' : ''}
                                onClick={() => write('')}
                              >
                                跟随主题
                              </button>
                              <button
                                className={isCustom ? 'active' : ''}
                                onClick={() => {
                                  if (!isCustom) {
                                    // 同底色：回填必须同时落记忆值；记忆值空时回落当前皮肤墨色
                                    const value = remembered || cssVar('--color-ink') || '#2c2b33'
                                    writeLast(value)
                                    write(value)
                                  } else if (remembered === '') {
                                    // 旧配置迁移：种子有值而记忆值缺失 → 补记
                                    writeLast(seed)
                                  }
                                }}
                              >
                                自定义
                              </button>
                            </div>
                            <label
                              className="relative flex h-[26px] w-[26px] flex-none cursor-pointer items-center justify-center overflow-hidden rounded-card shadow-[0_0_0_1px_rgba(0,0,0,.06),0_2px_6px_rgba(0,0,0,.28)]"
                              title="自定义文字色"
                            >
                              <span
                                className="pointer-events-none absolute inset-0"
                                style={{
                                  background:
                                    remembered || (isCustom ? seed : cssVar('--color-ink'))
                                }}
                              />
                              <input
                                type="color"
                                aria-label="自定义文字色"
                                value={remembered || seed || '#2c2b33'}
                                onChange={(event) => {
                                  writeLast(event.target.value)
                                  write(event.target.value)
                                }}
                                style={{ cursor: 'pointer' }}
                                className="pointer-events-auto absolute inset-0 h-full w-full cursor-pointer opacity-0"
                              />
                            </label>
                          </>
                        )
                      })()}
                    </div>
                  </Row>
                </>
              ) : null}
              <Row
                title="界面缩放"
                sub="整体放大或缩小界面（75%–150%），列表、字号、间距与滚动条一起走；即时生效"
              >
                <div className="sr-ctl flex items-center gap-2.5">
                  <Slider
                    /* 0.75–1.5 映射到 0–75（每 1 = 1%），onChange 量化到 5% 一档（0.05） */
                    value={settings.uiScale - 0.75}
                    max={0.75}
                    onChange={(raw) => set('uiScale')(Math.round((0.75 + raw) * 20) / 20)}
                    ariaLabel="界面缩放"
                    className="w-40"
                  />
                  <span className="sr-val w-9 text-right">
                    {Math.round(settings.uiScale * 100)}%
                  </span>
                </div>
              </Row>
            </section>

            {/* 播放分区常驻：启动行为三项与登录无关（本地模式同样生效）；
                音质上限 / 音量均衡依赖后端转码与 ffmpeg，仅登录态渲染 */}
            <section id="sec-play" className="set-pane on mb-8" aria-label="播放">
              <SecTitle label="播放" />
              <Row title="启动时" sub="打开应用时停在哪一页">
                <div className="sr-ctl">
                  <Select
                    label="启动时"
                    value={settings.startup}
                    options={STARTUP_OPTS}
                    onChange={set('startup')}
                  />
                </div>
              </Row>
              <Row title="记忆播放进度" sub="从上次听到的位置继续，不从头开始">
                <Toggle on={settings.rememberProgress} onChange={set('rememberProgress')} />
              </Row>
              <Row title="自动播放下一首" sub="当前曲目结束后接着播队列里的下一首">
                <Toggle on={settings.autoNext} onChange={set('autoNext')} />
              </Row>
              {loggedIn ? (
                <>
                  <Row
                    title="音质上限"
                    sub="只有后端配了对应转码等级才有效；「原始」表示不做任何处理"
                  >
                    <div className="sr-ctl">
                      <Select
                        label="音质上限"
                        value={settings.quality}
                        options={QUALITY_OPTS}
                        onChange={set('quality')}
                      />
                    </div>
                  </Row>
                  <Row
                    title="音量均衡"
                    tag
                    sub="启用 EBU R128 响度均衡，消除不同音源之间的音量差异。需要 ffmpeg，会增加 CPU 和首次播放延迟"
                  >
                    <Toggle on={settings.normalize} onChange={set('normalize')} />
                  </Row>
                </>
              ) : null}
            </section>

            {loggedIn ? (
              <section id="sec-library" className="set-pane on mb-8" aria-label="音乐库">
                <SecTitle label="音乐库" now={secNow('sec-library')} />
                <div id="lib-scan" className="set-sec">
                  <div className="sec-head">
                    <h5>扫描</h5>
                  </div>
                  {/* 副标题跟着选中档走：弹层里的 desc 与行内说明同源，选什么显示什么 */}
                  <Row
                    title="扫描后自动创建歌单"
                    tag
                    sub={AUTO_PLAYLIST_OPTS.find((o) => o.value === settings.autoPlaylist)?.desc}
                  >
                    <div className="sr-ctl">
                      <Select
                        label="扫描后自动创建歌单"
                        value={settings.autoPlaylist}
                        options={AUTO_PLAYLIST_OPTS}
                        onChange={set('autoPlaylist')}
                      />
                    </div>
                  </Row>
                  <Row
                    title="标题来源"
                    tag
                    sub="改完要用「全量扫描」再扫一次才生效（那一档会重读已入库文件的元数据）"
                  >
                    <div className="sr-ctl">
                      <Select
                        label="标题来源"
                        value={settings.titleSource}
                        options={TITLE_SOURCE_OPTS}
                        onChange={set('titleSource')}
                      />
                    </div>
                  </Row>
                  <Row
                    title="自动扫描间隔"
                    tag
                    sub="每隔这么久自动扫一次新文件；选「关闭」就只在手动点「重新扫描」时扫"
                  >
                    <div className="sr-ctl">
                      <Select
                        label="自动扫描间隔"
                        value={settings.scanInterval}
                        options={SCAN_INTERVAL_OPTS}
                        onChange={set('scanInterval')}
                      />
                    </div>
                  </Row>
                  <Row
                    title="扫描后自动计算音频指纹"
                    tag
                    sub="指纹只用于重复歌曲检测，大批量开启后会长时间占用 CPU；关着也能在「曲库维护」里手动算"
                  >
                    <Toggle on={settings.fingerprint} onChange={set('fingerprint')} />
                  </Row>
                  <Row
                    title="编辑元数据时回写音频文件"
                    tag
                    sub="关闭后只改数据库，本地文件的标签保持不变"
                  >
                    <Toggle on={settings.writeTags} onChange={set('writeTags')} />
                  </Row>
                  <Row
                    title="排除目录"
                    tag
                    sub="扫描时跳过这些目录；三种排除的作用范围不同，切页查看说明"
                    onHeaderClick={() => {
                      if (exDirty) {
                        notify('先保存或撤销排除配置的修改，再收起')
                        return
                      }
                      setExOpen((v) => !v)
                    }}
                    extra={
                      /* 折叠容器：grid 0fr→1fr 过渡（与导航子锚点 .nav-sub 同一手法），
                     收起时 visibility 保证 Tab 穿不进去 */
                      <div className={`ex-body${exOpen ? ' open' : ''}`}>
                        <div>
                          {/* 页签行：保存按钮已移到头部（有修改时出现「撤销/保存」对） */}
                          <div className="ex-bar">
                            <div className="ex-tabs" role="tablist">
                              {['名称排除', '路径排除', '歌单排除'].map((label, i) => (
                                <button
                                  key={label}
                                  className={settings.exTab === i ? 'active' : ''}
                                  role="tab"
                                  aria-selected={settings.exTab === i}
                                  onClick={() => set('exTab')(i)}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <span className="ex-tip">{EX_TIPS[settings.exTab]}</span>
                          <div className="ex-input">
                            <input
                              type="text"
                              placeholder={EX_PLACEHOLDERS[settings.exTab]}
                              autoComplete="off"
                              spellCheck={false}
                              value={exInput}
                              onChange={(e) => setExInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  addEx()
                                }
                              }}
                            />
                            <button onClick={addEx}>
                              <Icon name="i-plus" className="h-3 w-3" />
                              添加
                            </button>
                          </div>
                          <div className="ex-tags">
                            {exTags[settings.exTab].map((t) => (
                              <span key={t} className="ex-tag">
                                {t}
                                <Tooltip content="移除">
                                  <button aria-label={`移除 ${t}`} onClick={() => delEx(t)}>
                                    <Icon name="i-close" className="h-[11px] w-[11px]" />
                                  </button>
                                </Tooltip>
                              </span>
                            ))}
                          </div>
                          {/* 路径排除独有：目录树点选，勾选即加入/移出上方的路径列表 */}
                          {settings.exTab === 1 ? (
                            <div className="ex-tree">
                              <div className="ex-tree-head">
                                点文件夹加入/移出排除：{exTreeRootName || '音乐根目录'}
                              </div>
                              {exTreeRoot === null ? (
                                <div className="ex-tree-node">正在读取目录…</div>
                              ) : exTreeRoot.length === 0 ? (
                                <div className="ex-tree-node">
                                  没有读到子目录（尚未登录服务器，或根目录下没有子文件夹）
                                </div>
                              ) : (
                                renderTreeNodes(exTreeRoot, 0)
                              )}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    }
                  >
                    {/* 头部右侧：无修改=「收起/展开」指示（整行头部可点）；
                    有未保存修改=换成「撤销/保存」对（阻止冒泡），点完才能收起 */}
                    {exDirty ? (
                      <span className="ex-head-acts" onClick={(e) => e.stopPropagation()}>
                        <Tooltip content="放弃未保存的修改">
                          <button className="btn-soft sm" onClick={revertEx}>
                            撤销
                          </button>
                        </Tooltip>
                        <Tooltip content="保存排除配置">
                          <button className="lib-primary sm" onClick={saveEx}>
                            <Icon name="i-check" className="h-3 w-3" />
                            保存
                          </button>
                        </Tooltip>
                      </span>
                    ) : (
                      <span className={`ex-toggle${exOpen ? ' open' : ''}`} aria-hidden="true">
                        {exOpen ? '收起' : '展开'}
                        <Icon name="i-chev-down" className="h-[11px] w-[11px]" />
                      </span>
                    )}
                  </Row>
                  <Row
                    title="扫描进度"
                    tag
                    sub={
                      scan
                        ? scanning
                          ? `${scan.status} · ${scan.scanned_files}/${scan.total_files} · 导入 ${scan.imported_files} / 跳过 ${scan.skipped_files} / 失败 ${scan.failed_files}`
                          : `上次扫描：导入 ${scan.imported_files} / 跳过 ${scan.skipped_files} / 失败 ${scan.failed_files}`
                        : '尚未登录服务器，或还没有扫描记录'
                    }
                    extra={
                      <>
                        {scanning && scan && scan.total_files > 0 ? (
                          <div
                            className="lib-prog"
                            role="progressbar"
                            aria-valuenow={Math.floor(
                              (scan.scanned_files * 100) / scan.total_files
                            )}
                            aria-valuemin={0}
                            aria-valuemax={100}
                          >
                            <i
                              style={{
                                width: `${Math.floor((scan.scanned_files * 100) / scan.total_files)}%`
                              }}
                            ></i>
                          </div>
                        ) : null}
                        <div className="lib-btns">
                          <Tooltip content="扫描尚未入库的新文件（已在库里的按修改时间跳过）">
                            <button
                              className="lib-primary"
                              disabled={act !== null || scanning}
                              onClick={() => rescan(false)}
                            >
                              <Icon
                                name="i-refresh"
                                className={`h-3 w-3${act === 'scan' ? ' animate-spin' : ''}`}
                              />
                              重新扫描
                            </button>
                          </Tooltip>
                          <Tooltip content="忽略缓存：已入库的文件也重新读一遍元数据（改了「标题来源」就该跑它），慢">
                            <button
                              className="btn-soft"
                              disabled={act !== null || scanning}
                              onClick={() => rescan(true)}
                            >
                              全量扫描
                            </button>
                          </Tooltip>
                        </div>
                      </>
                    }
                  />
                </div>

                <div id="lib-meta" className="set-sec">
                  <div className="sec-head">
                    <h5>元数据维护</h5>
                  </div>
                  <Row title="使用标签覆盖标题" tag sub="网络歌曲元数据刷新时用音频标签覆盖标题">
                    <Toggle on={settings.useTagTitle} onChange={set('useTagTitle')} />
                  </Row>
                  <Row
                    title="刷新进度"
                    tag
                    sub={
                      meta
                        ? refreshing
                          ? `刷新中 · 已完成 ${meta.processed}/${meta.total}${
                              meta.failed > 0 ? `，失败 ${meta.failed}` : ''
                            }`
                          : meta.status === 'idle'
                            ? '尚未刷新过 · 重新探测元数据缺失的歌曲，只补空缺'
                            : `上次刷新${REFRESH_STATUS_LABEL[meta.status] ?? meta.status}：成功 ${Math.max(
                                0,
                                meta.processed - meta.failed
                              )} 首${meta.failed > 0 ? `，失败 ${meta.failed} 首` : ''}`
                        : '尚未登录服务器'
                    }
                    extra={
                      refreshing && meta && meta.total > 0 ? (
                        <div
                          className="lib-prog"
                          role="progressbar"
                          aria-valuenow={Math.floor((meta.processed * 100) / meta.total)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <i
                            style={{ width: `${Math.floor((meta.processed * 100) / meta.total)}%` }}
                          ></i>
                        </div>
                      ) : (
                        <button
                          className="lib-primary wide"
                          disabled={act !== null}
                          onClick={refreshMeta}
                        >
                          <Icon
                            name="i-refresh"
                            className={`h-3 w-3${act === 'refresh' ? ' animate-spin' : ''}`}
                          />
                          刷新元数据
                        </button>
                      )
                    }
                  />
                </div>

                <div id="lib-maint" className="set-sec">
                  <div className="sec-head">
                    <h5>曲库维护</h5>
                  </div>
                  <Row
                    title="清理失效歌曲"
                    tag
                    sub="把数据库里文件已经不存在的记录清掉（不动任何文件）"
                  >
                    <button className="btn-soft sm" disabled={act !== null} onClick={cleanMissing}>
                      <Icon name="i-trash" className="h-3 w-3" />
                      开始清理
                    </button>
                  </Row>
                  <Row
                    title="重复歌曲检测"
                    tag
                    sub={
                      fpRunning
                        ? `指纹计算中 ${fpPercent}% · 已算 ${fpProg?.computed ?? 0}/${fpTotal}${
                            fpProg && fpProg.failed > 0 ? ` · 失败 ${fpProg.failed}` : ''
                          }`
                        : fpStatus && !fpStatus.chromaprint_available
                          ? '后端未安装带 chromaprint 的 ffmpeg，算不出指纹 —— 检测重复与重建指纹都不可用'
                          : '同一段音频的不同副本指纹相同，靠它才能认出改过名的重复。指纹没算完时检测结果不完整。'
                    }
                    extra={
                      fpRunning ? (
                        /* 跑起来就换成进度条 + 中断：「检测重复」此刻结果不可信，菜单里的
                       重试/重算也没意义 —— 整组收起来（口径同「扫描进度」那一行） */
                        <>
                          <div
                            className="lib-prog"
                            role="progressbar"
                            aria-valuenow={fpPercent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                          >
                            <i style={{ width: `${fpPercent}%` }}></i>
                          </div>
                          {/* 自然宽度的琥珀警示钮：w-full 的描边软按钮铺满整行时看
                         起来像空输入框，不像按钮（2026-11-28 反馈） */}
                          <div className="lib-btns justify-end">
                            <button className="btn-warn" disabled={act !== null} onClick={cancelFp}>
                              <Icon name="i-close" className="h-3 w-3" />
                              {act === 'fp-cancel' ? '正在中断…' : '中断计算'}
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          {/* 全宽变体：四项统计一行排开，与下方全宽按钮组对齐（数字来自指纹状态接口） */}
                          <div className="lib-stat wide">
                            <div>
                              <span>本地歌曲</span>
                              <b>{fpStatus ? fpStatus.total : '—'}</b>
                            </div>
                            <div>
                              <span>已算指纹</span>
                              <b>{fpStatus ? fpStatus.computed : '—'}</b>
                            </div>
                            <div>
                              <span>待计算</span>
                              <b>{fpStatus ? fpStatus.missing : '—'}</b>
                            </div>
                            <div>
                              <span>失败</span>
                              <b className={fpStatus && fpStatus.failed > 0 ? 'bad' : ''}>
                                {fpStatus ? fpStatus.failed : '—'}
                              </b>
                            </div>
                          </div>
                          <div className="lib-btns split">
                            <button
                              className="lib-primary join"
                              disabled={checkingDup || act !== null}
                              onClick={checkDup}
                            >
                              <Icon
                                name="i-fingerprint"
                                className={`h-3 w-3${checkingDup ? ' animate-spin' : ''}`}
                              />
                              检测重复
                            </button>
                            <Tooltip content="更多检测选项">
                              <button
                                ref={dupCaretRef}
                                className={`lib-caret${dupMenu ? ' open' : ''}`}
                                aria-label="更多检测选项"
                                aria-expanded={!!dupMenu}
                                onClick={() => {
                                  if (dupMenu) {
                                    setDupMenu(null)
                                    return
                                  }
                                  const r = dupCaretRef.current!.getBoundingClientRect()
                                  setDupMenu({ x: r.right, y: r.bottom + 4 })
                                }}
                              >
                                <Icon name="i-chev-down" className="h-3 w-3" />
                              </button>
                            </Tooltip>
                          </div>
                        </>
                      )
                    }
                  />
                </div>

                <div id="lib-backup" className="set-sec">
                  <div className="sec-head">
                    <h5>歌单备份</h5>
                  </div>
                  <Row
                    title="导出歌单"
                    tag
                    sub="把全部歌单（含曲目顺序）打包成一个 JSON 文件存到本地"
                  >
                    <button
                      className="lib-primary sm"
                      disabled={act !== null}
                      onClick={exportPlaylistsToFile}
                    >
                      <Icon
                        name="i-download"
                        className={`h-3 w-3${act === 'export' ? ' animate-spin' : ''}`}
                      />
                      导出
                    </button>
                  </Row>
                  <Row
                    title="导入歌单"
                    tag
                    sub="从导出的 JSON 文件恢复；同名歌单默认合并，不覆盖已有条目"
                  >
                    <button
                      className="btn-soft sm"
                      disabled={act !== null}
                      onClick={importPlaylistsFromFile}
                    >
                      <Icon
                        name="i-upload"
                        className={`h-3 w-3${act === 'import' ? ' animate-spin' : ''}`}
                      />
                      导入
                    </button>
                  </Row>
                </div>
              </section>
            ) : null}

            <section id="sec-cache" className="set-pane on mb-8" aria-label="缓存">
              <SecTitle label="缓存" now={secNow('sec-cache')} />
              {loggedIn ? (
                <div id="cache-server" className="set-sec">
                  <div className="sec-head">
                    <h5>服务器缓存</h5>
                    <button
                      className="btn-soft sm ml-auto"
                      onClick={() => {
                        loadServerCache()
                        notify('缓存统计已刷新')
                      }}
                    >
                      <Icon name="i-refresh" className="h-3 w-3" />
                      刷新
                    </button>
                  </div>
                  <Row
                    title="占用"
                    tag
                    sub={
                      serverStats
                        ? `${formatCount(serverStats.file_count)} 个文件${
                            serverStats.max_size > 0
                              ? `，已用 ${Math.min(100, Math.round((serverStats.total_size / serverStats.max_size) * 100))}%`
                              : '，未设上限'
                          }`
                        : '尚未登录服务器'
                    }
                    extra={
                      <>
                        <div className="lib-stat tall">
                          <div>
                            <span>已用</span>
                            <b>{serverStats ? formatBytes(serverStats.total_size) : '—'}</b>
                          </div>
                          <div>
                            <span>上限</span>
                            <b>{serverStats ? cacheMaxLabel(serverStats.max_size) : '—'}</b>
                          </div>
                          <div>
                            <span>文件数</span>
                            <b>{serverStats ? formatCount(serverStats.file_count) : '—'}</b>
                          </div>
                        </div>
                        {serverStats && serverStats.max_size > 0 ? (
                          <div
                            className="lib-prog"
                            role="progressbar"
                            aria-valuenow={Math.min(
                              100,
                              Math.round((serverStats.total_size / serverStats.max_size) * 100)
                            )}
                            aria-valuemin={0}
                            aria-valuemax={100}
                          >
                            <i
                              style={{
                                width: `${Math.min(100, Math.round((serverStats.total_size / serverStats.max_size) * 100))}%`
                              }}
                            ></i>
                          </div>
                        ) : null}
                      </>
                    }
                  />
                  <Row
                    title="最大缓存大小"
                    tag
                    sub="超出后按最近最少使用淘汰旧文件；选「不限」缓存会一直长下去"
                  >
                    <div className="sr-ctl">
                      {/* 直接以字节为值读写 /cache-manage/config：服务端存着档位外的值时补一个当前值选项，别让它显示成别的档 */}
                      <Select
                        label="最大缓存大小"
                        value={serverCfg?.max_size ?? 0}
                        options={
                          serverCfg &&
                          !(CACHE_MAX_BYTES as readonly number[]).includes(serverCfg.max_size)
                            ? [
                                ...CACHE_MAX_OPTS.map((o, i) => ({
                                  value: CACHE_MAX_BYTES[i],
                                  label: o.label
                                })),
                                {
                                  value: serverCfg.max_size,
                                  label: formatBytes(serverCfg.max_size)
                                }
                              ]
                            : CACHE_MAX_OPTS.map((o, i) => ({
                                value: CACHE_MAX_BYTES[i],
                                label: o.label
                              }))
                        }
                        onChange={(bytes) =>
                          writeCacheConfig(
                            { max_size: bytes },
                            bytes === 0 ? '已改为不限' : '缓存上限已保存'
                          )
                        }
                      />
                    </div>
                  </Row>
                  <Row
                    title="缓存目录"
                    tag
                    sub={
                      serverCfg
                        ? serverCfg.cache_dir || `${serverCfg.default_cache_dir}（默认）`
                        : '尚未登录服务器'
                    }
                  >
                    <div className="sr-ctl">
                      {/* 验证 / 恢复默认 / 保存都收进弹窗，行内只留一个入口 */}
                      <button
                        className="lib-primary sm"
                        onClick={() => {
                          setCachePathDraft(serverCfg?.cache_dir ?? '')
                          setCacheCheck(null)
                          setCacheDlgOpen(true)
                        }}
                      >
                        <Icon name="i-pencil" className="h-3 w-3" />
                        修改
                      </button>
                    </div>
                  </Row>
                  <Row
                    title="缓存转码格式"
                    tag
                    sub="网络歌曲落盘时统一转成这个格式；「原始」按上游原格式存。转码需要后端有 ffmpeg"
                  >
                    <div className="sr-ctl">
                      {/* 值直传后端（swagger：format ∈ mp3/m4a/ogg/flac/wav，空 = 不转码） */}
                      <Select
                        label="缓存转码格式"
                        value={serverCfg?.transcode_format ?? ''}
                        options={TRANSCODE_FORMAT_OPTS}
                        onChange={(format) =>
                          writeCacheConfig(
                            // 从有损切走时把码率一并清掉：非法码率后端会回落「最高质量」
                            {
                              transcode_format: format,
                              transcode_quality: LOSSY_FORMATS.has(format)
                                ? (serverCfg?.transcode_quality ?? '')
                                : ''
                            },
                            format === '' ? '已改为不转码 · 按上游原格式落盘' : '缓存转码格式已保存'
                          )
                        }
                      />
                    </div>
                  </Row>
                  {serverCfg && LOSSY_FORMATS.has(serverCfg.transcode_format) ? (
                    <Row
                      title="转码码率"
                      tag
                      sub="只对 MP3 / M4A / OGG 生效；「最高质量」交给编码器自行决定"
                    >
                      <div className="sr-ctl">
                        {/* 后端对非法码率的处理就是回落最高质量，这里照样显示成最高质量 */}
                        <Select
                          label="转码码率"
                          value={
                            ['320', '192', '128'].includes(serverCfg.transcode_quality)
                              ? serverCfg.transcode_quality
                              : ''
                          }
                          options={TRANSCODE_QUALITY_OPTS}
                          onChange={(quality) =>
                            writeCacheConfig({ transcode_quality: quality }, '转码码率已保存')
                          }
                        />
                      </div>
                    </Row>
                  ) : null}
                  <Row
                    title="清理缓存"
                    tag
                    sub="删除已落盘的缓存文件；曲库、歌单与播放记录都不受影响，下次播放重新拉取"
                  >
                    <button
                      className="btn-danger sm"
                      disabled={act !== null}
                      onClick={cleanServerCache}
                    >
                      <Icon name="i-trash" className="h-3 w-3" />
                      清理
                    </button>
                  </Row>
                </div>
              ) : null}
              <div id="cache-client" className="set-sec">
                <div className="sec-head">
                  <h5>客户端缓存</h5>
                  <button
                    className="btn-soft sm ml-auto"
                    onClick={() => {
                      void window.songloft.cache
                        .stats()
                        .then(setClientStats)
                        .catch(() => undefined)
                      notify('缓存统计已刷新')
                    }}
                  >
                    <Icon name="i-refresh" className="h-3 w-3" />
                    刷新
                  </button>
                </div>
                <Row
                  title="占用"
                  sub={
                    clientStats
                      ? `${
                          clientStats.maxSize > 0
                            ? `已用 ${Math.min(100, Math.round((clientStats.size / clientStats.maxSize) * 100))}% · `
                            : '未设上限 · '
                        }封面图与接口响应缓存在本机磁盘上（Chromium 的会话缓存）`
                      : '正在统计本机缓存占用…'
                  }
                  extra={
                    <>
                      <div className="lib-stat tall">
                        <div>
                          <span>已用</span>
                          <b>{clientStats ? formatBytes(clientStats.size) : '—'}</b>
                        </div>
                        <div>
                          <span>上限</span>
                          <b>{clientStats ? cacheMaxLabel(clientStats.maxSize) : '—'}</b>
                        </div>
                      </div>
                      {clientStats && clientStats.maxSize > 0 ? (
                        <div
                          className="lib-prog"
                          role="progressbar"
                          aria-valuenow={Math.min(
                            100,
                            Math.round((clientStats.size / clientStats.maxSize) * 100)
                          )}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <i
                            style={{
                              width: `${Math.min(100, Math.round((clientStats.size / clientStats.maxSize) * 100))}%`
                            }}
                          ></i>
                        </div>
                      ) : null}
                    </>
                  }
                />
                <Row
                  title="最大缓存大小"
                  sub={
                    clientStats && clientStats.maxSize !== settings.clientCacheLimit
                      ? `已改为 ${settings.clientCacheLimit > 0 ? formatBytes(settings.clientCacheLimit) : '不限制'}，重启应用后生效（当前生效 ${cacheMaxLabel(clientStats.maxSize)}）`
                      : '超出上限后 Chromium 按最近最少使用淘汰文件；重启应用后生效'
                  }
                >
                  <div className="sr-ctl">
                    <Select
                      label="最大缓存大小"
                      value={settings.clientCacheLimit}
                      options={cacheLimitOptions}
                      onChange={(value) => {
                        // 「自定义…」只开弹窗，不落值（哨兵值不进配置）
                        if (value === CACHE_LIMIT_CUSTOM) {
                          openCacheLimit()
                          return
                        }
                        void update({ clientCacheLimit: value }).catch((error: unknown) =>
                          notify('保存失败：' + errText(error))
                        )
                      }}
                    />
                  </div>
                </Row>
                <Row
                  title="清理缓存"
                  sub="封面图与接口响应会被清掉，下次用到时重新从服务器拉取；曲库数据、登录状态与设置都不受影响"
                >
                  <button className="btn-danger sm" onClick={cleanClientCache}>
                    <Icon name="i-trash" className="h-3 w-3" />
                    清理
                  </button>
                </Row>
              </div>
            </section>

            <section id="sec-network" className="set-pane on mb-8" aria-label="网络">
              <SecTitle label="网络" now={secNow('sec-network')} />
              {loggedIn ? (
                <div id="net-proxy" className="set-sec">
                  <div className="sec-head">
                    <h5>代理</h5>
                  </div>
                  <Row
                    title="HTTP 代理"
                    tag
                    sub={
                      proxies.http
                        ? `当前：${proxies.http}`
                        : proxies.http === null
                          ? '尚未登录服务器'
                          : '未设置（直连）。填了之后后端访问外链（如导入歌单、抓取封面）都走它'
                    }
                  >
                    <button className="btn-soft sm" onClick={() => openProxyEdit('http')}>
                      <Icon name="i-pencil" className="h-3 w-3" />
                      修改
                    </button>
                  </Row>
                  <Row
                    title="GitHub 加速代理"
                    tag
                    sub={
                      proxies.github
                        ? `当前：${proxies.github}`
                        : proxies.github === null
                          ? '尚未登录服务器'
                          : '未设置。只在检查服务器更新时用到'
                    }
                  >
                    <button className="btn-soft sm" onClick={() => openProxyEdit('github')}>
                      <Icon name="i-pencil" className="h-3 w-3" />
                      修改
                    </button>
                  </Row>
                  <Row
                    title="私网代理白名单"
                    tag
                    sub={
                      proxies.allow && proxies.allow.length > 0
                        ? `已放行 ${proxies.allow.length} 条：${proxies.allow.join('、')}`
                        : proxies.allow === null
                          ? '尚未登录服务器'
                          : '未设置。后端默认拒绝纯代理私网/回环地址（这是 SSRF 防护），要代理内网资源才需要在这里放行'
                    }
                  >
                    <button className="btn-soft sm" onClick={() => openProxyEdit('allow')}>
                      <Icon name="i-pencil" className="h-3 w-3" />
                      修改
                    </button>
                  </Row>
                  <Row title="HLS 代理" tag sub="播放 m3u8 时由服务端代理切片，解决跨域与防盗链">
                    <Toggle on={settings.hlsProxy} onChange={set('hlsProxy')} />
                  </Row>
                </div>
              ) : null}
              <div id="net-security" className="set-sec">
                <div className="sec-head">
                  <h5>安全</h5>
                </div>
                <Row
                  title="忽略 SSL 证书校验"
                  sub="自签证书或内网证书才需要打开。开启后任何证书都会被接受，中间人能读到与服务器之间的全部内容"
                >
                  <Toggle on={settings.skipTlsVerify} onChange={set('skipTlsVerify')} />
                </Row>
              </div>
            </section>

            <section id="sec-keys" className="set-pane on mb-8" aria-label="快捷键">
              <SecTitle label="快捷键" />
              {SHORTCUTS.map((s) => (
                <Row key={s.title} title={s.title} sub={s.sub}>
                  <Keys keys={s.keys} />
                </Row>
              ))}
            </section>

            <section id="sec-about" className="set-pane on" aria-label="关于">
              <SecTitle label="关于" now={secNow('sec-about')} />
              <div id="about-version" className="set-sec">
                <div className="sec-head">
                  <h5>版本与更新</h5>
                </div>
                {/* 免登录时整行不摆（不是灰掉）：没有服务端可升级，而它下面每一次请求都要会话 */}
                {loggedIn ? (
                  <Row
                    title="服务器版本"
                    sub={
                      <>
                        {
                          '检查服务端有没有新版本；Docker 部署可以直接在线升级，也可以上传本地的二进制文件'
                        }
                        {serverCompat.message ? (
                          <span
                            className={`compat-note${serverCompat.level === 'untested' ? ' info' : ''}`}
                            data-compat={serverCompat.level}
                          >
                            {serverCompat.message}
                          </span>
                        ) : null}
                      </>
                    }
                  >
                    <div className="sr-ctl">
                      <span className="sr-val">
                        {backendVersion ? formatVersion(backendVersion) : '—'}
                      </span>
                      <button className="lib-primary sm" onClick={openServerUpgrade}>
                        检查更新
                      </button>
                    </div>
                  </Row>
                ) : null}
                <Row
                  title="客户端版本"
                  sub="从 GitHub Releases 分发；下载后可立即更新，下次启动也会提示安装"
                >
                  <div className="sr-ctl">
                    <span className="sr-val">{appInfo ? formatVersion(appInfo.version) : '—'}</span>
                    {/* 主操作只留给服务端那一行（与旧版一致）：客户端更新是次要入口 */}
                    <button className="btn-soft sm" onClick={() => setClientUpdateOpen(true)}>
                      检查更新
                    </button>
                  </div>
                </Row>
                <Row
                  title="客户端更新方式"
                  sub="关闭更新 = 不再联网检查；自动下载 = 后台下好，退出时安装"
                >
                  <div className="sr-ctl">
                    <Select
                      label="客户端更新方式"
                      value={settings.updateMode}
                      options={UPDATE_MODE_OPTS}
                      onChange={set('updateMode')}
                    />
                  </div>
                </Row>
              </div>
              {loggedIn ? (
                <div id="about-log" className="set-sec">
                  <div className="sec-head">
                    <h5>日志</h5>
                  </div>
                  <Row title="日志等级" sub="决定导出的日志里记多细；调高一档会多占磁盘" tag>
                    <div className="sr-ctl">
                      <Select
                        label="日志等级"
                        value={settings.logLevel}
                        options={LOG_LEVEL_OPTS}
                        onChange={set('logLevel')}
                      />
                    </div>
                  </Row>
                  <Row
                    title="导出日志"
                    sub={
                      <>
                        导出后端最近 10 MiB 落盘日志（纯文本，已逐行脱敏，不含音频内容）
                        <br />
                        报障时连同上面的版本号一起发过来
                      </>
                    }
                  >
                    <div className="sr-ctl">
                      <button className="btn-soft sm" disabled={act !== null} onClick={exportLogs}>
                        <Icon
                          name="i-download"
                          className={`h-3 w-3${act === 'log-export' ? ' animate-spin' : ''}`}
                        />
                        导出日志
                      </button>
                    </div>
                  </Row>
                </div>
              ) : null}
              <div id="about-license" className="set-sec">
                <div className="sec-head">
                  <h5>许可与构建</h5>
                </div>
                <Row
                  title="开源许可"
                  sub={`SONGLOFT ${appInfo?.version ?? ''} · 图标来自 Lucide（ISC）`}
                >
                  <div className="sr-ctl">
                    <span className="sr-val">MIT</span>
                    {/* 只给本仓库的 GitHub 地址，主进程 shell 打开系统浏览器 */}
                    <button
                      className="btn-soft sm"
                      onClick={() => void window.songloft.shell.openExternal(REPO_URL)}
                    >
                      <Icon name="i-link" className="h-3 w-3" />
                      本仓库
                    </button>
                  </div>
                </Row>
              </div>
            </section>
          </div>
        </div>

        {/* 恢复默认确认：全局弹窗（portal 到 body + fixed 全屏遮罩，见 .set-mask 注释） */}
        {resetOpen
          ? createPortal(
              <div className="set-mask open">
                <div className="set-dlg" role="dialog" aria-modal="true" aria-labelledby="sr-title">
                  <div className="sd-h">
                    <b id="sr-title">恢复默认设置？</b>
                    <Tooltip content="关闭">
                      <button
                        className="sd-x"
                        onClick={() => setResetOpen(false)}
                        aria-label="关闭"
                      >
                        <Icon name="i-close" className="h-[13px] w-[13px]" />
                      </button>
                    </Tooltip>
                  </div>
                  <p className="sd-p">
                    常规 / 播放 / 音乐库 / 缓存 / 网络页的选项都会回到初始值，主题回到暮紫。
                    <br />
                    已登录时，音量归一化、自动歌单、标题来源、扫描间隔、指纹、写标签、HLS
                    代理与日志级别也会同步复位到服务器。
                    <br />
                    不受影响：登录状态与访问令牌、曲库与歌单、最近播放与播放进度、已装插件的来源记录；
                    服务器上的排除目录、代理与服务端缓存配置同样保持原样。
                  </p>
                  <div className="sd-f">
                    <button className="btn-soft" onClick={() => setResetOpen(false)}>
                      取消
                    </button>
                    <button
                      className="btn-danger solid"
                      onClick={() => {
                        setResetOpen(false)
                        setExTags(DEFAULT_SETTINGS.excludedDirs.map((list) => [...list]))
                        setExSaved(DEFAULT_SETTINGS.excludedDirs.map((list) => [...list]))
                        setExTreeOpen([])
                        setExInput('')
                        setActive('sec-general')
                        setActiveSub('')
                        scrollEl()?.scrollTo({ top: 0 })
                        void onReset()
                          .then((result: SettingsResetResult) => {
                            /*
                             * 三级提示：本机一定成功了，差别在服务端那一半。
                             * ★ 不能笼统报「已恢复默认」—— 服务端没同步时，下次启动
                             *   syncServer 会把旧值拉回来，用户会以为复位自己失效了。
                             */
                            if (result.server === 'failed') {
                              notify(
                                `本地已恢复默认 · 服务端同步失败：${result.error ?? '未知原因'}`
                              )
                              return
                            }
                            notify(
                              result.server === 'skipped'
                                ? '已恢复默认设置 · 未登录，服务端设置未同步'
                                : '已恢复默认设置 · 主题回到暮紫'
                            )
                          })
                          .catch((error: unknown) => notify('恢复默认失败：' + errText(error)))
                        // 排除项的权威在服务端，且「恢复默认」不该把出厂示例写回服务器：
                        // 本地先落回示例值，有会话就用服务端真值盖回来
                        const client = tryClient()
                        if (client) {
                          void getMusicPath(client)
                            .then((mp) => {
                              setExMusicPath(mp.path)
                              const lists = [
                                mp.exclude_dirs,
                                mp.exclude_paths,
                                mp.auto_create_exclude_dirs
                              ]
                              setExTags(lists.map((l) => [...l]))
                              setExSaved(lists)
                            })
                            .catch(() => undefined)
                        }
                      }}
                    >
                      恢复默认
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )
          : null}

        {cacheDlgOpen
          ? createPortal(
              <div className="set-mask open">
                <div
                  className="set-dlg"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="cache-dlg-title"
                >
                  <div className="sd-h">
                    <b id="cache-dlg-title">修改缓存目录</b>
                    <Tooltip content="关闭">
                      <button
                        className="sd-x"
                        onClick={() => setCacheDlgOpen(false)}
                        aria-label="关闭"
                      >
                        <Icon name="i-close" className="h-[13px] w-[13px]" />
                      </button>
                    </Tooltip>
                  </div>
                  <p className="sd-p">
                    留空表示用后端默认目录（{serverCfg?.default_cache_dir || 'data/music_cache'}）。
                    <br />
                    换目录不会自动搬走旧缓存，旧目录里的文件得自己清理。
                  </p>
                  {/* Enter 直接保存：路径输入的最高频动作就是输完确认 */}
                  <input
                    className="cache-path"
                    type="text"
                    placeholder={serverCfg?.default_cache_dir || 'data/music_cache（默认）'}
                    autoComplete="off"
                    spellCheck={false}
                    value={cachePathDraft}
                    onChange={(e) => {
                      setCachePathDraft(e.target.value)
                      // 改过之后旧的验证结论就不作数了，别让它挂在那儿
                      setCacheCheck(null)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        saveCachePath()
                      }
                    }}
                  />
                  {/* 验证结论：可用给绿字（含是否新建了目录、磁盘余量），不可用给后端的原因 */}
                  {cacheCheck ? (
                    <p
                      className={`m-0 text-body leading-[1.5] ${
                        cacheCheck.valid ? 'text-[#35c88c]' : 'text-danger'
                      }`}
                    >
                      {cacheCheck.valid
                        ? `可用${cacheCheck.created ? '（已创建目录）' : ''} · 所在磁盘剩余 ${formatBytes(cacheCheck.free_size)}`
                        : (cacheCheck.error ?? '这个目录不可用')}
                    </p>
                  ) : null}
                  <div className="sd-f">
                    {/* 左侧是路径工具（验证 / 恢复默认），右侧确认对（取消 / 保存） */}
                    <div className="lead">
                      <button
                        className="btn-soft"
                        disabled={cacheChecking}
                        onClick={verifyCachePath}
                      >
                        {cacheChecking ? '验证中…' : '验证'}
                      </button>
                      <button
                        className="btn-soft"
                        onClick={() => {
                          setCachePathDraft('')
                          setCacheCheck(null)
                          notify('已切回默认目录 · 保存后生效')
                        }}
                      >
                        恢复默认
                      </button>
                    </div>
                    <button className="btn-soft" onClick={() => setCacheDlgOpen(false)}>
                      取消
                    </button>
                    <button className="lib-primary" onClick={saveCachePath}>
                      保存
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )
          : null}

        {/*
          本机缓存上限的「自定义…」：数值 + 单位，保存才落值。
          复用缓存目录那套弹窗外壳（.set-mask / .set-dlg / .cache-path），不新增设计体系。
        */}
        {cacheLimitOpen
          ? createPortal(
              <div className="set-mask open">
                <div
                  className="set-dlg"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="cache-limit-title"
                >
                  <div className="sd-h">
                    <b id="cache-limit-title">自定义缓存上限</b>
                    <Tooltip content="关闭">
                      <button
                        className="sd-x"
                        onClick={() => setCacheLimitOpen(false)}
                        aria-label="关闭"
                      >
                        <Icon name="i-close" className="h-[13px] w-[13px]" />
                      </button>
                    </Tooltip>
                  </div>
                  <p className="sd-p">
                    可用范围 {formatBytes(CLIENT_CACHE_LIMIT_MIN)} –{' '}
                    {formatBytes(CLIENT_CACHE_LIMIT_MAX)}，按 MB 取整。
                    <br />
                    超出上限后 Chromium 按最近最少使用淘汰文件；重启应用后生效。
                  </p>
                  <div className="cache-limit-row">
                    <input
                      className="cache-path"
                      type="number"
                      min={1}
                      step="any"
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label="缓存上限数值"
                      value={cacheLimitDraft}
                      onChange={(e) => {
                        setCacheLimitDraft(e.target.value)
                        setCacheLimitError('')
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          saveCacheLimit()
                        }
                      }}
                    />
                    <Select
                      label="单位"
                      inModal
                      value={cacheLimitUnit}
                      options={CACHE_LIMIT_UNIT_OPTS}
                      onChange={(unit) => {
                        setCacheLimitUnit(unit)
                        setCacheLimitError('')
                      }}
                    />
                  </div>
                  {cacheLimitError ? <p className="cache-limit-err">{cacheLimitError}</p> : null}
                  <div className="sd-f">
                    <button className="btn-soft" onClick={() => setCacheLimitOpen(false)}>
                      取消
                    </button>
                    <button className="lib-primary" onClick={saveCacheLimit}>
                      保存
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )
          : null}

        {proxyEdit
          ? createPortal(
              <div className="set-mask open">
                <div
                  className="set-dlg"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="proxy-dlg-title"
                >
                  <div className="sd-h">
                    <b id="proxy-dlg-title">
                      {proxyEdit === 'http'
                        ? 'HTTP 代理'
                        : proxyEdit === 'github'
                          ? 'GitHub 加速代理'
                          : '私网代理白名单'}
                    </b>
                    <Tooltip content="关闭">
                      <button className="sd-x" onClick={() => setProxyEdit(null)} aria-label="关闭">
                        <Icon name="i-close" className="h-[13px] w-[13px]" />
                      </button>
                    </Tooltip>
                  </div>
                  {proxyEdit === 'allow' ? (
                    /* 白名单是一串「每行一条」的值：textarea 才放得下 */
                    <textarea
                      className="border-line focus:border-accent m-0 w-full rounded-md border border-solid bg-surface p-2 text-body text-ink outline-none"
                      rows={6}
                      placeholder={'192.168.1.0/24\n10.0.0.8'}
                      autoComplete="off"
                      spellCheck={false}
                      value={proxyDraft}
                      onChange={(e) => setProxyDraft(e.target.value)}
                    />
                  ) : (
                    <input
                      className="cache-path"
                      type="text"
                      placeholder="http://192.168.1.1:7890"
                      autoComplete="off"
                      spellCheck={false}
                      value={proxyDraft}
                      onChange={(e) => setProxyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          saveProxy()
                        }
                      }}
                    />
                  )}
                  <p className="sd-p">
                    {proxyEdit === 'allow'
                      ? '每条可以是单个 IP 或 CIDR 网段，每行一条。只在命中白名单时后端才允许代理访问私网地址。'
                      : '留空表示不使用代理。支持 http / https / socks5。'}
                  </p>
                  <div className="sd-f">
                    <button className="btn-soft" onClick={() => setProxyEdit(null)}>
                      取消
                    </button>
                    <button className="lib-primary" disabled={act !== null} onClick={saveProxy}>
                      {act === 'proxy' ? '保存中…' : '保存'}
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )
          : null}

        {/* 检测重复的下拉菜单：portal 到 body，caret 按钮右下角对齐（fixed 不受 .set-xscroll 裁切） */}
        {dupMenu
          ? createPortal(
              <div
                className="dup-pop"
                role="menu"
                aria-label="更多检测选项"
                style={{ left: dupMenu.x, top: dupMenu.y }}
              >
                <button
                  role="menuitem"
                  disabled={act !== null || !fpReady || (fpStatus?.failed ?? 0) === 0}
                  title={!fpReady ? '后端缺少 chromaprint，算不出指纹' : undefined}
                  onClick={() => {
                    setDupMenu(null)
                    startFingerprint({ retryFailed: true })
                  }}
                >
                  <Icon name="i-refresh" className="h-3 w-3" />
                  重试识别
                </button>
                <button
                  role="menuitem"
                  disabled={act !== null || (fpStatus?.failed ?? 0) === 0}
                  onClick={() => {
                    setDupMenu(null)
                    showFailedFp()
                  }}
                >
                  <Icon name="i-info" className="h-3 w-3" />
                  失败详情
                </button>
                <i className="dup-sep" />
                <button
                  role="menuitem"
                  disabled={act !== null || !fpReady}
                  title={!fpReady ? '后端缺少 chromaprint，算不出指纹' : undefined}
                  onClick={() => {
                    setDupMenu(null)
                    recomputeAll()
                  }}
                >
                  <Icon name="i-sparkles" className="h-3 w-3" />
                  全量重算
                </button>
              </div>,
              document.body
            )
          : null}

        {/* 重复检测结果 / 指纹失败清单：清单类弹窗（宽度放宽，各自处理 Esc），portal 到 body */}
        {dupResult
          ? createPortal(
              <DuplicatesModal result={dupResult} onClose={() => setDupResult(null)} />,
              document.body
            )
          : null}
        {failedOpen
          ? createPortal(
              <FailedFingerprintsModal
                items={failedItems}
                loading={failedLoading}
                onRetry={retryFailedFp}
                onClose={() => setFailedOpen(false)}
              />,
              document.body
            )
          : null}

        {/* 两个更新弹窗：客户端更新打开即查；服务端升级先拉进度再查（防止把进行中的进度抹掉） */}
        {clientUpdateOpen
          ? createPortal(
              <ClientUpdateModal
                currentVersion={appInfo?.version ?? ''}
                onClose={() => setClientUpdateOpen(false)}
              />,
              document.body
            )
          : null}
        {serverUpgradeOpen
          ? createPortal(
              <UpgradeModal onClose={() => setServerUpgradeOpen(false)} />,
              document.body
            )
          : null}
      </div>
    </div>
  )
}
