import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { Song } from '@/lib/data'
import { LibraryList } from './LibraryCore'
import { RMI, RMH } from '@/lib/wbui'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'
import { menuKeys, ptRect, useRmenu } from './rmenu'
import { InfiniteFoot, useInfinite } from '@/lib/infinite'
import { useDismissOnOutside } from '@/lib/use-dismiss-on-outside'

export type Playlist = {
  key: string
  name: string
  meta: string
  cv: number
  hid?: boolean
}

const PD_T = [
  '雨夜列车',
  '蓝色台风',
  '空白磁带',
  '慢速快门',
  '无人便利店',
  '玻璃海',
  '冷萃',
  '夜航西飞',
  '潮汐',
  '十六毫米',
  '橘子汽水',
  '光年之外',
  '旧唱片行',
  '雾中风景',
  '沙滩上的收音机',
  '折返',
  '纸飞机',
  '磁力线',
  '静音模式',
  '八月未央',
  '逆光',
  '跳房子',
  '木星时刻',
  '白色噪音',
  '南方车站',
  '火柴盒',
  '落水天',
  '空气人',
  '数字花园',
  '后窗',
  '月台',
  '消失的第七天',
  '星轨',
  '长夜漫游',
  '半糖',
  '高架桥下',
  '潮间带',
  '木马',
  '铁皮屋顶',
  '小雨转晴',
  '风筝误',
  '咖啡因',
  '失焦',
  '深海来信',
  '午夜广播',
  '琥珀',
  '慢船去中国',
  '风速十九米'
]
const PD_R = [
  '陈默',
  '林一',
  '双生花',
  '夜航',
  '麦田',
  '可乐',
  '苏打绿岛',
  '无风带',
  '阿岚',
  '白噪计划',
  '山雾',
  '低空飞行',
  '陶子',
  '纸片人',
  '南方小站',
  '猫町',
  '逆流',
  '拾光',
  '木箱',
  '半野',
  '赤道',
  '晚风',
  '云图',
  '海边'
]
const PD_B = [
  '夜行记',
  '潮汐表',
  '空白带',
  '慢速',
  '便利贴',
  '玻璃屋',
  '冷萃集',
  '西飞',
  '折返点',
  '秒速',
  '橘子汽水',
  '光年',
  '旧唱片',
  '雾中',
  '纸飞机',
  '磁力线'
]
const PD_G = ['电子', '民谣', '摇滚', '爵士', '流行', '古典']
const SORTS: [string, string][] = [
  ['名称', 'A → Z'],
  ['歌手', 'A → Z'],
  ['专辑', 'A → Z'],
  ['时长', '短 → 长']
]
// 与 wbui / MusicPanes 的 DD_ITEM 同一份串（原稿 pdBuildSort 的 dd-item 结构）
const DD_ITEM =
  'dd-item [&.on]:bg-accent-soft [&.on]:font-semibold [&.on]:text-accent [&.on_.ck]:opacity-100 [&.on_.hint]:opacity-72 [&.on_.hint]:text-accent [&_.ck]:flex-none [&_.ck]:h-[11px] [&_.ck]:opacity-0 [&_.ck]:text-accent [&_.ck]:w-[11px] [&_.hint]:flex-none [&_.hint]:tabular-nums [&_.hint]:text-[9px] [&_.hint]:text-ink-3 [&_.nm]:flex-1 [&_.nm]:min-w-0 [&_.nm]:overflow-hidden [&_.nm]:text-ellipsis [&_.nm]:whitespace-nowrap duration-[100ms] flex gap-1.5 hover:bg-surface-2 hover:text-ink items-center pb-[5px] pl-1.5 pr-2 pt-[5px] rounded-md text-[10.5px] text-ink-2 text-left transition-all w-full'
// 封面色表：[封面色类, 中文名]（原稿 WBUI.GRAD 第 1/2 列），卡片用的是同一份
const CVG_NAMES = ['黄橙', '紫', '绿', '珊瑚']

function hash(s: string) {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

function makeSongs(p: Playlist): Song[] {
  const m = p.meta.match(/(\d+)\s*本地(?:\s*·\s*(\d+)\s*网络)?/)
  const l = m ? parseInt(m[1], 10) : 0
  const w = m ? parseInt(m[2] || '0', 10) : 0
  const h = hash(p.key)
  const out: Song[] = []
  for (let i = 0; i < l + w; i++) {
    const d = 138 + ((h + i * 37) % 212)
    out.push({
      id: `pd:${p.key}:${i}`,
      t: PD_T[(h + i * 7) % PD_T.length],
      r: PD_R[(h * 3 + i * 11) % PD_R.length],
      b: PD_B[(h * 5 + i * 13) % PD_B.length],
      gen: PD_G[(h + i * 5) % PD_G.length],
      f: ['FLAC', 'MP3', 'M4A', 'WAV'][(h + i * 3) % 4],
      d: Math.floor(d / 60) + ':' + ('0' + (d % 60)).slice(-2),
      cv: (['g1', 'g2', 'g3', 'g4'] as const)[(h + i * 2) % 4],
      src: i < l ? 'loc' : 'net',
      hid: i > 0 && i % 7 === 3
    })
  }
  return out
}

const BTN_SOLID =
  'btn-solid [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-accent border-transparent border-solid border flex duration-[150ms] flex-none gap-1.5 hover:brightness-[1.07] px-3 py-[5px] rounded-[14px] shadow-[0_2px_6px_rgba(127,119,221,.3)] text-[10.5px] text-white transition-all'
const BTN_SOFT =
  'btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface-2 border-line border-solid border flex duration-[150ms] flex-none gap-1.5 hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] text-[10.5px] text-ink-2 transition-all'
const LNK =
  'lnk [&.icobtn.on]:bg-accent-soft [&.icobtn.on]:text-accent [&.icobtn.on_.icon]:text-accent [&.icobtn]:px-1.5 [&.icobtn]:py-[3px] [&.icobtn_.icon]:h-[13px] [&.icobtn_.icon]:w-[13px] [&:hover_.icon]:text-accent [&_.icon]:duration-[120ms] [&_.icon]:h-3 [&_.icon]:text-ink-3 [&_.icon]:transition-all [&_.icon]:w-3 items-center flex duration-[120ms] gap-[5px] hover:bg-surface-2 hover:text-ink px-[7px] py-[3px] rounded-[5px] text-[10px] text-ink-2 transition-all whitespace-nowrap'
const VSW =
  'vsw [&_button.on]:bg-surface [&_button.on]:shadow-[0_1px_2px_rgba(0,0,0,.07)] [&_button.on]:text-accent [&_button:not(.on):hover]:text-accent [&_button]:duration-[120ms] [&_button]:grid [&_button]:h-4.5 [&_button]:place-items-center [&_button]:rounded [&_button]:text-ink-3 [&_button]:transition-all [&_button]:w-5.5 [&_button_.icon]:h-[11px] [&_button_.icon]:w-[11px] items-center bg-surface-2 border-line border-solid border flex flex-none gap-[1px] ml-1 p-[1px] rounded-md'
const CHIP =
  'chip [&.on]:bg-accent-soft [&.on]:border-transparent [&.on]:font-semibold [&.on]:text-accent [&:hover:not(.on)]:border-accent [&:hover:not(.on)]:text-accent bg-surface border-line border-solid border duration-[120ms] px-2.5 py-1 rounded-xl text-[10px] text-ink-2 transition-all'
const DD_MENU =
  'dd-menu bg-surface border-line border-solid border invisible min-w-[170px] opacity-0 origin-top-right p-1 pointer-events-none absolute right-0 rounded-[9px] scale-.98 shadow-[var(--shadow)] top-[calc(100%_+_6px)] transition-[opacity_.12s,transform_.12s,visibility_.12s] z-[60]'
// 歌单描述与名字一一对应，存在模块级（原稿 PDESC 同款做法，进详情/重开弹窗都还在）
const PDESC: Record<string, string> = {}

export function PlaylistDetail({
  playlist,
  pinned,
  allNames,
  onBack,
  onRename,
  onToggleHide,
  onTogglePin,
  onDelete
}: {
  playlist: Playlist
  pinned: boolean
  /** 全部歌单名（重名校验用，原稿 byName 口径）；不传则跳过重名检查 */
  allNames?: string[]
  onBack: () => void
  onRename: (name: string) => void
  onToggleHide: () => void
  onTogglePin: () => void
  onDelete: () => void
}) {
  const [name, setName] = useState(playlist.name)
  const [q, setQ] = useState('')
  const [view, setView] = useState<'list' | 'grid'>('list')
  const [sortIdx, setSortIdx] = useState(0)
  const [sortOpen, setSortOpen] = useState(false)
  const sortRef = useRef<HTMLDivElement>(null)
  const closeSort = useCallback(() => setSortOpen(false), [])
  useDismissOnOutside(sortRef, sortOpen, closeSort)
  const [dim, setDim] = useState('')
  const [showHidden, setShowHidden] = useState(false)
  const [playId, setPlayId] = useState('')
  const [favs, setFavs] = useState<Set<string>>(new Set())
  const [removed, setRemoved] = useState<Set<string>>(new Set())
  const [menu, setMenu] = useState<{ id: string; rect: DOMRect } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [toast, setToast] = useState('')
  const [editing, setEditing] = useState(false)
  const [delOpen, setDelOpen] = useState(false)
  const delCancelRef = useRef<HTMLButtonElement>(null)
  const [desc, setDesc] = useState('')
  const [edErrOn, setEdErrOn] = useState(false)
  const [edHint, setEdHint] = useState('列表和详情标题都用这个名字，最多 24 个字')
  const edNameRef = useRef<HTMLInputElement>(null)
  const edFromRef = useRef('')
  // 封面色序号：playlist.cv 来自父级（prop 只读），换封面用本地态覆盖显示（原稿 PD.cv）
  const [cv, setCv] = useState(playlist.cv)
  const paneRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const songs = useMemo(() => makeSongs(playlist), [playlist.key])

  useEffect(() => () => window.clearTimeout(timer.current), [])
  // 删除确认框打开时焦点默认落「取消」，回车不会误删
  useEffect(() => {
    if (delOpen) delCancelRef.current?.focus()
  }, [delOpen])

  const notify = (msg: string) => {
    setToast(msg)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 1800)
  }

  // 「刷新」= 数据按歌单名重算 + 临时状态归零 + 滚回顶部；720ms 防连点（原稿 pdReload + #pd-refresh）
  const reload = () => {
    if (refreshing) return
    setRefreshing(true)
    setQ('')
    setSortIdx(0)
    setSortOpen(false)
    setDim('')
    setShowHidden(false)
    setPlayId('')
    const scroller = bodyRef.current?.firstElementChild as HTMLElement | null
    scroller?.scrollTo(0, 0)
    notify('已重新读取「' + playlist.name + '」· ' + songs.length + ' 首')
    window.setTimeout(() => setRefreshing(false), 720)
  }

  const toggleFav = (id: string) => {
    setFavs((m) => {
      const n = new Set(m)
      if (n.has(id)) {
        n.delete(id)
        notify('已取消收藏')
      } else {
        n.add(id)
        notify('已收藏')
      }
      return n
    })
  }

  const openMenu = (id: string, e: MouseEvent<HTMLElement>) => {
    if (!songById(id)) return
    if (e.type === 'contextmenu') {
      // 右键：以鼠标点为锚打开；同一条目再右键 = 挪到新位置，不做 toggle 收起
      e.preventDefault()
      setMenu({ id, rect: ptRect(e.clientX, e.clientY) })
      return
    }
    if (menu && menu.id === id) {
      setMenu(null)
      return
    } // 再点同一个 ⋯ = 收起
    setMenu({ id, rect: e.currentTarget.getBoundingClientRect() })
  }

  // 从歌单移除是真删：列表里拿掉一首；卡片上的首数由父级维护，这里不动（原稿 pdDelSong 口径）
  const delSong = (id: string) => {
    const s = songById(id)
    if (!s) return
    setRemoved((m) => {
      const n = new Set(m)
      n.add(id)
      return n
    })
    if (playId === id) setPlayId('')
    notify('已从歌单移除「' + s.t + '」')
  }

  const songById = (id: string) => songs.find((s) => s.id === id) || null

  const menuAct = (k: string) => {
    if (!menu) return
    const o = songById(menu.id)
    setMenu(null)
    if (!o) return
    if (k === 'fav') {
      toggleFav(o.id)
      return
    }
    if (k === 'del') {
      delSong(o.id)
      return
    }
    if (k === 'play') {
      setPlayId(o.id)
      notify('播放「' + o.t + '」')
      return
    }
    if (k === 'next') {
      notify('已加入下一首播放')
      return
    }
    if (k === 'queue') {
      notify('已加入播放队列')
      return
    }
    if (k === 'plist') {
      notify('选择要加入的歌单…')
      return
    }
    if (k === 'artist') {
      notify('查看歌手：' + o.r)
      return
    }
    if (k === 'album') {
      notify('查看专辑：' + o.b.replace(/[《》]/g, ''))
      return
    }
  }

  // 菜单开合与定位统一走 rmenu.ts：⋯ 右对齐 anchor / 右键鼠标点锚、夹在详情面板内、外点 / Esc / 滚动 / 缩放收起
  // （原稿 pdMenuOpen / pdMenuClose 规则）
  useRmenu(menu, setMenu, menuRef, { paneRef, ctxSel: '[data-rmenu],[data-sid]' })

  const live = songs.filter((s) => !removed.has(s.id))
  const visible = live
    .filter((s) => {
      if (!showHidden && s.hid) return false
      if (!q) return true
      return (
        s.t.toLowerCase().includes(q.toLowerCase()) || s.r.toLowerCase().includes(q.toLowerCase())
      )
    })
    .sort((a, b) => {
      const ka = dim === 'artist' ? a.r : dim === 'album' ? a.b : a.gen || ''
      const kb = dim === 'artist' ? b.r : dim === 'album' ? b.b : b.gen || ''
      if (dim && ka !== kb) return ka.localeCompare(kb, 'zh')
      if (sortIdx === 1) return a.r.localeCompare(b.r, 'zh')
      if (sortIdx === 2) return a.b.localeCompare(b.b, 'zh')
      if (sortIdx === 3) {
        const sec = (d: string) => {
          const x = d.split(':')
          return Number(x[0]) * 60 + Number(x[1])
        }
        return sec(a.d) - sec(b.d)
      }
      return a.t.localeCompare(b.t, 'zh')
    })

  // 无限滚动分页（详情列表为 LT 内滚形态：滚动容器是列表根自身，哨兵由 footer 渲染在根内）。
  // 换歌单 / 改搜索 / 隐藏切换重置；纯排序与分类分组不重置。
  const inf = useInfinite(visible, { resetKey: `${playlist.key}:${q}:${String(showHidden)}` })

  const total = live.length
  const loc = live.filter((s) => s.src === 'loc').length
  const net = total - loc
  const sec = live.reduce((n, s) => {
    const x = s.d.split(':')
    return n + Number(x[0]) * 60 + Number(x[1])
  }, 0)
  const mins = Math.round(sec / 60)
  const dur = mins >= 60 ? Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分' : mins + ' 分钟'
  const sub = total
    ? total +
      ' 首 · 本地 ' +
      loc +
      ' · 网络 ' +
      net +
      ' · ' +
      dur +
      (live.some((s) => s.hid) ? ' · ' + live.filter((s) => s.hid).length + ' 首已隐藏' : '') +
      (q && visible.length !== total ? ' · 匹配 ' + visible.length + ' 首' : '') +
      (inf.total ? ' · 已加载 ' + inf.loaded + ' / ' + inf.total : '')
    : '这个歌单还没有歌'

  const dims = [
    { id: 'artist', label: '歌手', count: new Set(live.map((s) => s.r)).size },
    { id: 'album', label: '专辑', count: new Set(live.map((s) => s.b)).size },
    { id: 'genre', label: '流派', count: new Set(live.map((s) => s.gen)).size }
  ]
  // 正在播时主按钮变「停止播放」+ 暂停图标；播放态落在 playId 上（原稿 pdSyncBtns）
  const playing = !!playId
  const playAll = () => {
    if (playId) {
      setPlayId('')
      notify('已停止播放「' + playlist.name + '」')
      return
    }
    if (!visible.length) {
      notify('这个歌单里没有可播放的歌')
      return
    }
    setPlayId(visible[0].id)
    const scroller = bodyRef.current?.firstElementChild as HTMLElement | null
    scroller?.scrollTo(0, 0)
    notify(
      '播放「' + playlist.name + '」全部 ' + visible.length + ' 首 · 从「' + visible[0].t + '」开始'
    )
  }
  // 大图换封面：四套渐变循环 g1→g2→g3→g4→g1；卡片封面由父级渲染，短暂不同步（原稿 #pd-cv click）
  const cycleCover = () => {
    const n = (cv + 1) % 4
    setCv(n)
    notify('封面已换成「' + CVG_NAMES[n] + '」')
  }
  // ---- 编辑信息：改名 / 改描述（原稿 edOpen/edSave 口径）----
  useEffect(() => {
    if (!editing) return
    edFromRef.current = playlist.name
    setName(playlist.name)
    setDesc(PDESC[playlist.name] || '')
    setEdErrOn(false)
    setEdHint('列表和详情标题都用这个名字，最多 24 个字')
    edNameRef.current?.focus()
    edNameRef.current?.select()
  }, [editing, playlist.name])
  const edErr = (msg: string) => {
    setEdErrOn(true)
    setEdHint(msg)
    edNameRef.current?.focus()
  }
  const edSave = () => {
    const now = name.trim()
    const d = desc.trim()
    const old = edFromRef.current
    if (!now) return edErr('歌单名不能为空')
    if (now !== old && (allNames || []).includes(now)) return edErr('已经有同名歌单了，换一个')
    if (now !== old) onRename(now)
    if (d) PDESC[now] = d
    else delete PDESC[now]
    setEditing(false)
    notify(now === old ? '已更新「' + now + '」的信息' : '已改名为「' + now + '」')
  }

  return (
    <div
      ref={paneRef}
      className="content on flex-1 overflow-hidden relative px-7.5 py-6.5"
      data-pane="pl-detail"
    >
      <div className="pd-head items-start flex flex-none gap-3.5">
        <Tooltip content="点击更换封面">
          <button
            className="pd-cv group [&:hover_.pd-cvov]:opacity-100 [&:focus-visible_.pd-cvov]:opacity-100 border-0 cursor-pointer flex-none h-[92px] m-0 overflow-hidden p-0 relative rounded-[10px] shadow-[0_4px_14px_rgba(40,35,80,.16)] w-[92px]"
            aria-label="更换封面"
            onClick={cycleCover}
          >
            <span
              className={`pd-cvbg after:bg-[radial-gradient(circle_at_68%_18%,rgba(255,255,255,.28),transparent_62%)] after:content-[''] after:inset-0 after:absolute block h-full relative w-full g${(cv % 4) + 1}`}
            ></span>
            <span className="pd-cvov [&_.icon]:h-[15px] [&_.icon]:w-[15px] absolute bg-[rgba(12,10,24,.56)] duration-[160ms] flex flex-col font-normal gap-[3px] inset-0 items-center justify-center opacity-0 text-[9px] text-white tracking-[.2px] transition-opacity">
              <Icon name="i-camera" />
              更换封面
            </span>
          </button>
        </Tooltip>
        <div className="flex flex-1 flex-col min-w-0">
          <Tooltip content="返回歌单列表">
            <button
              className="-ml-1 [&:hover_.icon]:text-accent [&_.icon]:h-[13px] [&_.icon]:text-ink-3 [&_.icon]:w-[13px] [&_.icon]:duration-[120ms] [&_.icon]:transition-all items-center text-ink-3 flex duration-[120ms] gap-1 hover:text-accent px-1 py-[1px] rounded-[4px] self-start text-[10.5px] transition-all"
              onClick={onBack}
            >
              <Icon name="i-back" />
              全部歌单
            </button>
          </Tooltip>
          <div className="pd-title font-bold leading-[1.25] mt-[1px] text-[17px] text-ink tracking-[.2px] truncate">
            {name}
          </div>
          <div className="pd-sub mt-[3px] text-[10.5px] text-ink-3">{sub}</div>
          <div className="items-center flex flex-none gap-1.5 mt-[9px]">
            <Tooltip content={playing ? '停止播放这个歌单' : '从第一首开始播这个歌单'}>
              <button className={BTN_SOLID} onClick={playAll}>
                <Icon name={playing ? 'i-pause' : 'i-play'} />
                {playing ? '停止播放' : '播放全部'}
              </button>
            </Tooltip>
            <Tooltip content="重新读取这个歌单的歌曲文件">
              <button
                className={`${BTN_SOFT}${refreshing ? ' pl-refreshing' : ''}`}
                disabled={refreshing}
                onClick={reload}
              >
                刷新
              </button>
            </Tooltip>
            <Tooltip content="改名 / 改描述 / 换封面">
              <button className={BTN_SOFT} onClick={() => setEditing(true)}>
                编辑信息
              </button>
            </Tooltip>
            <i className="bg-line flex-none h-3.5 mx-0.5 w-[1px]"></i>
            <Tooltip content={pinned ? '取消置顶' : '置顶这个歌单'}>
              <button className={`${LNK} icobtn${pinned ? ' on' : ''}`} onClick={onTogglePin}>
                <Icon name="i-pin" />
                {pinned ? '取消置顶' : '置顶'}
              </button>
            </Tooltip>
            <Tooltip content={playlist.hid ? '恢复显示这个歌单' : '从列表里隐藏这个歌单'}>
              <button
                className={`${LNK} icobtn${playlist.hid ? ' on' : ''}`}
                onClick={onToggleHide}
              >
                <Icon name={playlist.hid ? 'i-eye' : 'i-eye-off'} />
                {playlist.hid ? '取消隐藏' : '隐藏'}
              </button>
            </Tooltip>
            <Tooltip content="删除这个歌单（不动歌曲文件）">
              <button
                className="lnk [&_.icon]:h-3 [&_.icon]:w-3 [&_.icon]:text-ink-3 [&:hover_.icon]:text-[#C8625C] items-center flex duration-[120ms] gap-[5px] hover:bg-[rgba(217,112,107,.11)] hover:text-[#C8625C] px-[7px] py-[3px] rounded-[5px] text-[10px] text-ink-2 transition-all whitespace-nowrap"
                onClick={() => setDelOpen(true)}
              >
                <Icon name="i-trash" />
                删除
              </button>
            </Tooltip>
          </div>
        </div>
      </div>

      <div className="pd-bar h-6 items-center flex flex-none gap-2">
        <label className="[&:focus-within]:bg-surface [&:focus-within]:border-accent items-center bg-surface-2 border-line border-solid border flex flex-none gap-1.5 h-6 px-2 rounded-[7px] transition-all w-[172px]">
          <Icon name="i-search" className="h-[13px] w-[13px] text-ink-3" />
          <input
            className="bg-transparent border-0 flex-1 min-w-0 outline-none p-0 text-[10.5px] text-ink"
            placeholder="搜索歌名 / 歌手"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <div className="pd-tools items-center flex flex-none gap-0.5 ml-[auto]">
          <div ref={sortRef} className={`sortdd flex-none relative${sortOpen ? ' open' : ''}`}>
            <Tooltip content="排序方式">
              <button
                className={LNK}
                aria-haspopup="listbox"
                aria-expanded={sortOpen ? 'true' : 'false'}
                onClick={() => setSortOpen((v) => !v)}
              >
                <Icon name="i-sort" />
                <span>{SORTS[sortIdx][0]}</span>
                <Icon name="i-chev-down" className="caret ml-[-1px] h-2.5 w-2.5" />
              </button>
            </Tooltip>
            <div
              className={`${DD_MENU}${sortOpen ? ' !opacity-100 !visible !pointer-events-auto !scale-100' : ''}`}
              role="listbox"
              aria-label="排序方式"
            >
              {SORTS.map(([label, hint], i) => (
                <button
                  key={label}
                  className={`${DD_ITEM}${i === sortIdx ? ' on' : ''}`}
                  role="option"
                  aria-selected={i === sortIdx ? 'true' : 'false'}
                  onClick={() => {
                    setSortIdx(i)
                    setSortOpen(false)
                  }}
                >
                  <Icon name="i-check" className="ck" />
                  <span className="nm">{label}</span>
                  <span className="hint">{hint}</span>
                </button>
              ))}
            </div>
          </div>
          <Tooltip content="按分类浏览">
            <button
              className={`${LNK} icobtn${dim ? ' on' : ''}`}
              onClick={() => setDim((v) => (v ? '' : 'artist'))}
            >
              <Icon name="i-tag" />
            </button>
          </Tooltip>
          <Tooltip content="显示隐藏歌曲">
            <button
              className={`${LNK} icobtn${showHidden ? ' on' : ''}`}
              onClick={() => setShowHidden((v) => !v)}
            >
              <Icon name={showHidden ? 'i-eye' : 'i-eye-off'} />
            </button>
          </Tooltip>
          <div className={VSW}>
            <Tooltip content="列表视图">
              <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>
                <Icon name="i-list-music" />
              </button>
            </Tooltip>
            <Tooltip content="缩略图视图">
              <button className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')}>
                <Icon name="i-grid" />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>

      {dim ? (
        <div className="flex flex-none gap-1.5 items-center overflow-x-auto overflow-y-hidden [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {dims.map((d) => (
            <button
              key={d.id}
              className={`${CHIP}${dim === d.id ? ' on' : ''}`}
              onClick={() => setDim(d.id)}
            >
              {d.label}
              <em className="not-italic tabular-nums text-[9px] text-ink-3">{d.count}</em>
            </button>
          ))}
        </div>
      ) : null}

      <div ref={bodyRef} className="flex flex-1 flex-col min-h-0" id="pd-body">
        {visible.length ? (
          <LibraryList
            songs={inf.items}
            view={view}
            current={playId}
            selected={null}
            withSrc
            withAct
            favs={favs}
            moreId={menu?.id}
            footer={<InfiniteFoot inf={inf} />}
            onSelect={(id) => setPlayId((p) => (p === id ? '' : id))}
            onFav={toggleFav}
            onMore={openMenu}
          />
        ) : (
          <div className="[&_.icon]:h-7 [&_.icon]:opacity-42 [&_.icon]:w-7 [&_b]:font-semibold [&_b]:text-[12px] [&_b]:text-ink-2 [&_span]:text-[10px] [&_span]:text-ink-3 flex flex-1 flex-col gap-[7px] items-center justify-center text-ink-3">
            <Icon name={q ? 'i-search' : 'i-list-add'} />
            <b>{q ? '没有匹配的歌曲' : '这个歌单还没有歌'}</b>
            <span>
              {q ? '换个关键词试试，或点亮眼睛看隐藏歌曲' : '从曲库搜索歌名，拖进来就能加进歌单'}
            </span>
          </div>
        )}
      </div>

      {editing ? (
        <div
          className="rc-mask open [&.open]:flex items-center bg-[rgba(30,27,48,.26)] hidden inset-0 justify-center p-3.5 absolute z-30"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditing(false)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              edSave()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setEditing(false)
            }
          }}
        >
          <div
            className="rc-dialog bg-surface border-line border-solid border flex flex-col gap-[9px] max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-[0_20px_48px_rgba(20,18,40,.26)] w-[358px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ed-title"
          >
            <div className="rc-h [&_b]:text-ink [&_b]:text-[13px] [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
              <b id="ed-title">编辑歌单信息</b>
              <Tooltip content="关闭">
                <button
                  className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-[120ms] h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-[5px] transition-all w-5.5"
                  aria-label="关闭"
                  onClick={() => setEditing(false)}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            </div>

            <div className="rc-field flex flex-col gap-1">
              <label className="rc-l text-ink-2 text-[10.5px] font-semibold" htmlFor="ed-name">
                歌单名
              </label>
              <input
                ref={edNameRef}
                className={`rc-in [&.err]:border-[#D9706B] [&.err]:shadow-[0_0_0_2px_rgba(217,112,107,.13)] bg-surface-2 border-line border-solid border text-ink duration-[120ms] focus:bg-surface focus:border-accent focus:outline-none focus:shadow-[0_0_0_2px_rgba(127,119,221,.13)] text-[10.5px] h-7 placeholder:text-ink-3 px-[9px] py-0 rounded-[7px] transition-all${edErrOn ? ' err' : ''}`}
                id="ed-name"
                type="text"
                maxLength={24}
                autoComplete="off"
                spellCheck={false}
                placeholder="给这个歌单起个名字"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <div
                className={`rc-hint [&.err]:text-[#C8625C] text-ink-3 text-[9.5px] leading-[1.45]${edErrOn ? ' err' : ''}`}
                id="ed-name-hint"
              >
                {edHint}
              </div>
            </div>

            <div className="rc-field flex flex-col gap-1">
              <label className="rc-l text-ink-2 text-[10.5px] font-semibold" htmlFor="ed-desc">
                描述
              </label>
              <input
                className="rc-in [&.err]:border-[#D9706B] [&.err]:shadow-[0_0_0_2px_rgba(217,112,107,.13)] bg-surface-2 border-line border-solid border text-ink duration-[120ms] focus:bg-surface focus:border-accent focus:outline-none focus:shadow-[0_0_0_2px_rgba(127,119,221,.13)] text-[10.5px] h-7 placeholder:text-ink-3 px-[9px] py-0 rounded-[7px] transition-all"
                id="ed-desc"
                type="text"
                maxLength={40}
                autoComplete="off"
                spellCheck={false}
                placeholder="一句话说说这个歌单（可以留空）"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
              />
            </div>

            <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
              <button
                className="btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface border-line border-solid border text-ink-2 flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:bg-accent-soft hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] transition-all"
                onClick={() => setEditing(false)}
              >
                取消
              </button>
              <button
                className="btn-solid [&.is-off]:opacity-42 [&.is-off]:pointer-events-none [&.is-off]:shadow-[none] [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-accent border-transparent border-solid border text-white flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:brightness-[1.07] px-3 py-[5px] rounded-[14px] shadow-[0_2px_6px_rgba(127,119,221,.3)] transition-all"
                onClick={edSave}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {menu && songById(menu.id) ? (
        <div
          ref={menuRef}
          className="rmenu outline-none"
          role="menu"
          tabIndex={-1}
          onKeyDown={menuKeys}
          onContextMenu={(e) => e.preventDefault()}
          data-rmenu={menu.id}
        >
          <div className={RMH}>
            {songById(menu.id)!.t} — {songById(menu.id)!.r}
          </div>
          <button className={RMI} role="menuitem" data-rm="play" onClick={() => menuAct('play')}>
            <Icon name="i-play" />
            <span>播放</span>
          </button>
          <button className={RMI} role="menuitem" data-rm="next" onClick={() => menuAct('next')}>
            <Icon name="i-next" />
            <span>下一首播放</span>
          </button>
          <button className={RMI} role="menuitem" data-rm="queue" onClick={() => menuAct('queue')}>
            <Icon name="i-queue" />
            <span>加入播放队列</span>
          </button>
          <i className="rm-sep bg-line block h-[1px] mx-0.5 my-1"></i>
          <button className={RMI} role="menuitem" data-rm="plist" onClick={() => menuAct('plist')}>
            <Icon name="i-list-add" />
            <span>加入歌单…</span>
          </button>
          <button
            className={`${RMI}${favs.has(menu.id) ? ' on' : ''}`}
            role="menuitem"
            data-rm="fav"
            onClick={() => menuAct('fav')}
          >
            <Icon name="i-heart" />
            <span>{favs.has(menu.id) ? '取消收藏' : '收藏'}</span>
          </button>
          {songById(menu.id)!.r ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="artist"
              onClick={() => menuAct('artist')}
            >
              <Icon name="i-user" />
              <span>查看歌手：{songById(menu.id)!.r}</span>
            </button>
          ) : null}
          {songById(menu.id)!.b ? (
            <button
              className={RMI}
              role="menuitem"
              data-rm="album"
              onClick={() => menuAct('album')}
            >
              <Icon name="i-disc" />
              <span>查看专辑：{songById(menu.id)!.b}</span>
            </button>
          ) : null}
          <i className="rm-sep bg-line block h-[1px] mx-0.5 my-1"></i>
          <button
            className={`${RMI} danger`}
            role="menuitem"
            data-rm="del"
            onClick={() => menuAct('del')}
          >
            <Icon name="i-trash" />
            <span>从歌单移除</span>
          </button>
        </div>
      ) : null}

      {delOpen ? (
        <div
          className="rc-mask cf-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 fixed z-32"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDelOpen(false)
          }}
        >
          <div
            className="rc-dialog cf-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-[0_20px_48px_rgba(20,18,40,.26)] w-[344px]"
            role="dialog"
            aria-modal="true"
          >
            <div className="rc-h [&_b]:text-ink [&_b]:text-[13px] [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
              <b>删除歌单？</b>
              <Tooltip content="关闭">
                <button
                  className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-[120ms] h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-[5px] transition-all w-5.5"
                  onClick={() => setDelOpen(false)}
                >
                  <Icon name="i-close" />
                </button>
              </Tooltip>
            </div>

            <div className="cf-song items-center bg-surface-2 flex gap-[9px] min-w-0 px-2 py-[7px] rounded-[9px]">
              <span
                className={`cf-cv g${(cv % 4) + 1} bg-[linear-gradient(135deg,#F6D365,#F9A03F)] flex-none h-8.5 rounded-[7px] shadow-[inset_0_0_0_1px_rgba(255,255,255,.16)] w-8.5`}
              ></span>
              <span className="cf-info [&_b]:text-ink [&_b]:text-[11.5px] [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-2 [&_span]:text-[9.5px] [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap flex flex-1 flex-col gap-[1px] min-w-0">
                <b>{playlist.name}</b>
                <span>{sub}</span>
              </span>
            </div>

            <div className="cf-note text-ink-2 text-[9.8px] leading-[1.5]">
              只删除歌单本身，歌单里的歌曲和本地文件不受影响。
            </div>

            <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
              <button
                ref={delCancelRef}
                className="btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface border-line border-solid border text-ink-2 flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:bg-accent-soft hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] transition-all"
                onClick={() => setDelOpen(false)}
              >
                取消
              </button>
              <button
                className="btn-solid cf-ok [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-[#C8625C] border-transparent border-solid border text-white flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:brightness-[1.07] px-3 py-[5px] rounded-[14px] shadow-[0_2px_6px_rgba(200,98,92,.3)] transition-all"
                onClick={() => {
                  setDelOpen(false)
                  onDelete()
                }}
              >
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className={`toast${toast ? ' on' : ''}`} role="status">
        {toast}
      </div>
    </div>
  )
}
