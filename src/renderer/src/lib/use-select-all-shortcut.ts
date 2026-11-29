/**
 * 歌曲列表的 `Ctrl/⌘ + A` 全选（旧 renderer useSelectAllShortcut 的同口径移植）。
 *
 * 两种情形，**必须分开处理**（这也是这个 hook 存在的全部理由）：
 *
 *   1. 整份列表已经在手 → 一下全选那些行。选出来的是完整对象，播放 / 入队立刻可用。
 *   2. 筛选结果还有没渲染出来的分页（无限滚动只画了前几页）→ 手上只有一部分。
 *      **第一下立刻把手上这批选上**（高亮随实际数量出现）——「按了 Ctrl+A」本来就该
 *      当场有结果。但那还不是「全选」：整份筛选里还有没加载的部分。所以第一下顺带
 *      弹一条 3 秒的提示「再按一次 Ctrl + A 选中全部 N 首」，第二下（3 秒内）才把
 *      范围扩到整份筛选 —— 一个键盘版的确认框：不用把指针移过去点按钮，超时不管它
 *      就是「就要手上这些了」。
 *
 * ★ 快捷键监听挂在 window 上、但只在 `active` 为真时生效：原生页各占一个常驻页面槽，
 *   藏起来的那几页同样会收到 keydown —— 不挡的话，在设置页按 Ctrl+A 会把曲库页的
 *   列表也选中。
 * ★ 事件处理器每次渲染都刷新（存在 ref 里），而监听本身只随 active 装卸：列表一页页
 *   加载时 loaded / total 一直变，若把它们放进依赖，监听会被反复拆装，而这期间正好
 *   按下的那一下就可能落在空档里。
 * ★ 一律 `preventDefault()`：不拦的话 Chromium 会去「选中页面上的文字」，把整页文字刷蓝。
 * ★ 焦点在输入框 / 文本域 / 下拉框里时让开 —— 那里 Ctrl+A 是「全选这段文字」，是本行
 *   本业的常规操作，抢过来会很讨厌（lib/keyboard 的 isTypingTarget）。
 */

import { useEffect, useRef } from 'react'

import { isTypingTarget } from '@/lib/keyboard'

/** 「再按一次」的有效期 = 那条提示自己消失的时间（ToastHost 的 3 秒 TTL，同一个数） */
export const SELECT_ALL_CONFIRM_TIMEOUT = 3000

export interface SelectAllShortcutOptions {
  /** 这一页现在看不看得见（页面槽常驻，藏起来的那些不该抢快捷键） */
  active: boolean
  /** 当前已加载（已渲染进列表）的行数 —— 全选「已在手的那些」用它 */
  loaded: number
  /** 这一份筛选的总首数（可能比已加载的多） */
  total: number
  /** 还有没有没加载出来的行（列表 hook 算好的那一位，别自己拿 loaded < total 重算） */
  hasMore: boolean
  /** 全选**已经在手**的那些行（行选中：能直接播放 / 入队） */
  onSelectAllRows: () => void
  /** 全选**整份筛选结果**（含还没加载出来的部分） */
  onSelectAllIds: () => void | Promise<void>
  /**
   * 第一击提示的覆盖文案（默认「再按一次 Ctrl + A 选中全部 N 首」）。
   * 全选范围不是「整份列表」时覆盖 —— 文件夹视图的范围口径是当前文件夹，
   * N 就不该拿整份筛选的总数来念。
   */
  moreTip?: string
  /** 二次确认完成提示的覆盖文案（默认「已选中全部 N 首」） */
  doneTip?: string
  /** 提示出口（全局 toast；「再按一次」的问询与「已选中全部」的结果都从这走） */
  tip: (message: string) => void
}

export function useSelectAllShortcut(options: SelectAllShortcutOptions): void {
  const { active } = options
  /** 最新一次的入参与回调：处理器从这里读，监听器因此不必随每次渲染重绑 */
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })

  /** 已经问过一次、正等第二下确认 */
  const armed = useRef(false)
  /** 那 3 秒的计时器（见 SELECT_ALL_CONFIRM_TIMEOUT） */
  const timer = useRef<number | null>(null)

  const disarm = (): void => {
    armed.current = false
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
  }

  useEffect(() => {
    if (!active) {
      // 切走了：上一次的「再按一次」作废，免得回来时对着一条看不见的提示按下去
      disarm()
      return
    }

    const onKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey
      if (!mod || event.altKey) return
      /*
       * 认键看两样：
       *   · `key` 转小写 —— CapsLock、Shift 都可能给出大写 `A`，那仍是「按了 A」；
       *   · `code` 兜底 —— 非拉丁键盘布局下 Ctrl+A 报出来的 `key` 是别的字母
       *     （俄文 `ф`、希腊文 `α`…），而物理位置 `KeyA` 不变。
       * `shiftKey` 刻意**不**拦：Ctrl+Shift+A 也是「全选」的常见按法。
       */
      if (event.key.toLowerCase() !== 'a' && event.code !== 'KeyA') return
      if (isTypingTarget(event.target)) return

      const { loaded, total, hasMore, onSelectAllRows, onSelectAllIds, moreTip, doneTip, tip } =
        latest.current
      // 列表还没到 / 空了：没有可选的，连默认行为也不用拦
      if (total === 0) return

      event.preventDefault()

      /*
       * ★ 第一下就**立刻**把手上已经加载的那些全选上（高亮随实际数量出现）。
       *   这是「按了 Ctrl+A」的直接结果，不该等第二次才见效 —— 先前的写法是先弹一句
       *   问询、第二下才动手，于是第一下看上去毫无反应。
       *   至于「整份筛选（含还没加载的）」那一层，才是需要第二下确认的部分（见下面）。
       */
      onSelectAllRows()

      // 整份都在手：这一下就已经全选完了
      if (!hasMore && loaded >= total) {
        disarm()
        return
      }

      // 还有没加载的。已经问过一次 → 这一下是「是」：把范围扩到整份筛选
      if (armed.current) {
        disarm()
        /*
         * 完成提示等 onSelectAllIds 收尾再报：曲库文件夹视图的「全选（含未加载）」
         * 要先 loadAll 再推导，同步报的话 toast 抢在选中真正扩出去之前。
         * 同步回调走微任务，时序上仍是立即。
         */
        void Promise.resolve(onSelectAllIds()).then(() => {
          tip(doneTip ?? `已选中全部 ${total} 首`)
        })
        return
      }

      // 还没问过：问一句。几秒内没有第二下就当作「就这样吧」（手上这些已经选上了）
      armed.current = true
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        timer.current = null
        armed.current = false
      }, SELECT_ALL_CONFIRM_TIMEOUT)
      // 只说「再按一次会选中全部」：还差多少首是内部账，用户关心的是「全选到哪」
      tip(moreTip ?? `再按一次 Ctrl + A 选中全部 ${total} 首`)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      disarm()
    }
  }, [active])
}
