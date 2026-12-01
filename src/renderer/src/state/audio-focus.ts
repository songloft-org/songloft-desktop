/**
 * 「本机同一时刻只出一路声音」的**编排层**：音乐 ↔ 扩展页 的音频焦点分发。
 *
 * 三条边界，写在这里免得后来的人再猜：
 *
 * 1. **应用内的音乐与视频天然互斥，这个模块不碰那一层。** 音频、视频歌曲、视频电台共用
 *    `state/player-core` 那一颗模块级 `<video>`（见那里的说明），满窗播放只是把它搬进界面，
 *    从来不存在第二路管线。真正会叠音的只有**扩展页**：切回音乐面时扩展面只是
 *    `display:none`（App 里两个常驻 `.surface`），`<webview>` 不卸载、声音继续。
 * 2. **扩展 → 音乐：真的把音乐停下。** 判据是 webview 的 `media-started-playing` 事件
 *    （Electron 的 guest 级事件，与扩展自己怎么写页面无关）。
 * 3. **音乐 → 扩展：只发通知，不代劳。** 客户端**不调用** `webview.setAudioMuted` ——
 *    整页静音会让扩展「看起来在放、其实没声」，扩展也就无从知道自己该不该恢复。
 *    只推一条 `audioFocus`（见 lib/plugin-host-bridge），由扩展自己暂停。
 *    ★ 代价是显式的：不处理这条事件的扩展在音乐起播后仍会与音乐同时出声。这不是遗漏，
 *      是「只请求、不代劳」这个取舍的必然结果；要兜底就得回到静音，那会牺牲上面那条语义。
 *
 * ★ 「谁让路」的口径是**后起者胜**：扩展先放、用户点播放 → 扩展收手；音乐先放、扩展起播
 *   → 音乐暂停。判定与副作用清单全在 state/audio-focus-policy（纯函数、有单测），这里只负责
 *   把事件喂进去、把动作落到真实的 `pause()` / 推送 上。
 *
 * ★ 投送（DLNA）期间**不参与判定**：那一路声音在局域网音箱上，本机没有出声
 *   （player-core 的 castBridge 分支根本不给 audio 设 src），与扩展不构成争用。
 *   所以这里的「音乐占用中」是 `playing && !casting`。
 */

import { audioFocusScript, type AudioFocusPayload } from '@/lib/plugin-host-bridge'
import { useDlna } from './dlna'
import { focusActions, nextPhase, type FocusEvent, type FocusPhase } from './audio-focus-policy'
import { playerCore } from './player-core'
import { toast } from './useToasts'

/**
 * 扩展页元素需要的最小能力：能执行一段脚本。
 *
 * ★ 不直接 import 组件里的 `WebviewEl`：那会把「状态层 → 组件层」的依赖反过来，
 *   而且这里只用得到 `executeJavaScript` 一项。
 */
export interface ExtensionViewElement extends HTMLElement {
  executeJavaScript?: (script: string) => Promise<unknown>
}

/** 当前挂着的扩展页（同一时刻最多一个；切扩展时旧元素先注销、新元素再注册） */
const views = new Map<string, ExtensionViewElement>()

/**
 * 当前相位。模块级而不是 zustand：它只影响「下一步做什么」，没有任何一处界面直接读它，
 * 也不该被 React 的重渲染节奏带偏（一次 `pause()` 会同步产生好几条事件）。
 */
let phase: FocusPhase = 'idle'

/** 上一次「音乐是否占用本机输出」的取值，用来把连续状态变化折成稀疏的 start / stop */
let lastLocalSound = false

/** 本机此刻是不是音乐在出声（投送不算：声音在音箱上，见文件头） */
function localSound(): boolean {
  return playerCore.getState().playing && !useDlna.getState().casting
}

/** 往一个扩展页推一条音频焦点事件；失败静默（与 pushTheme / pushPlayerState 同口径） */
function pushFocus(view: ExtensionViewElement | undefined, payload: AudioFocusPayload): void {
  if (!view?.executeJavaScript) return
  try {
    const promise = view.executeJavaScript(audioFocusScript(payload))
    void promise?.catch(() => undefined)
  } catch {
    /* 页面还没 ready / 已销毁：下一次 dom-ready 会补一次，不在这里纠缠 */
  }
}

/** 推给所有挂着的扩展页（正常只有一个） */
function pushFocusAll(payload: AudioFocusPayload): void {
  for (const view of views.values()) pushFocus(view, payload)
}

/**
 * 一个事件进来：先算新相位，**先把相位写下去，再执行动作**。
 *
 * ★ 顺序不能反。`pause-music` 里的 `playerCore.getState().pause()` 会引发 `playing: false`，订阅那边
 *   立刻送来一条 `music-stop`；若此刻相位还停在 `music`，那条事件就会被当成「用户自己暂停」
 *   → 推 `idle` 给扩展（等于告诉它「可以继续放」），互斥当场失效。见 audio-focus-policy 注释 1。
 */
function dispatch(event: FocusEvent): void {
  const prev = phase
  const next = nextPhase(prev, event)
  if (next === prev) return
  phase = next

  for (const action of focusActions(prev, next)) {
    if (action === 'pause-music') {
      // 走 store 的动作（不是 audio.pause()）：投送中它会把「暂停」发给音箱
      playerCore.getState().pause()
      /*
       * 一句话说明「为什么音乐自己停了」。只在相位从 music 跨到 plugin 时有这一个动作，
       * 所以天然不会一次起播弹好几条；用户再按播放就是新的意图，不受这条提示影响。
       */
      toast('扩展正在播放，已暂停音乐', 'info')
      continue
    }
    pushFocusAll(action === 'notify-music' ? 'music' : 'idle')
  }
}

/**
 * 扩展页上报「我开始出声了 / 我停了」。
 *
 * 由 components/ExtendedMode 的 PluginWebView 接 webview 的 `media-started-playing` 与
 * `media-paused` 事件后调用（那两个是 guest 级事件，扩展自己怎么写页面都拦不住）。
 */
export function reportExtensionMedia(playing: boolean): void {
  dispatch(playing ? 'plugin-start' : 'plugin-stop')
}

/**
 * 登记一个扩展开页。
 *
 * ★ 只登记、不推送：此刻页面还没 ready（`executeJavaScript` 会静默失败）。
 *   相位对齐由 `syncExtensionFocus()` 在 `dom-ready` 之后做。
 */
export function registerExtensionView(entryPath: string, view: ExtensionViewElement): void {
  views.set(entryPath, view)
}

/**
 * 注销扩展开页（切扩展 / 关掉 / 组件卸载）。
 *
 * ★ 最后一个视图走了要补一条 `plugin-stop`：否则相位会停在 `plugin`，而那条规则会**无视**
 *   后续的 `music-stop`（见 audio-focus-policy），下一次用户暂停音乐就再也通知不到任何人了。
 *   `plugin → idle` 本身不产生动作（不会自动恢复音乐），所以这一步是安全的。
 */
export function unregisterExtensionView(entryPath: string): void {
  views.delete(entryPath)
  if (views.size === 0) dispatch('plugin-stop')
}

/**
 * 把一个扩展页对齐到当前相位（`dom-ready` 之后调）。
 *
 * ★ 为什么必须有：音乐正在放的时候新打开一个扩展，页面首帧不会收到任何「音乐在响」的通知
 *   —— 它只会看到一份 `playerState`。少了这一下，扩展会在音乐还在放的时候自己响起来，
 *   而这正是本模块要挡住的那件事。
 */
export function syncExtensionFocus(entryPath: string): void {
  const view = views.get(entryPath)
  if (!view) return
  // 只有相位是 music 才需要提示扩展收手；其余情况按 idle 告知，避免它误以为音乐一直在放
  pushFocus(view, phase === 'music' ? 'music' : 'idle')
}

/**
 * 装上焦点分发：订阅「本机是否有音乐在出声」与投送状态，返回幂等 disposer。
 *
 * ★ 挂在 App 的启动编排里，与媒体键 / 托盘命令同批安装、同批摘除（HMR 重挂安全）。
 * ★ 这里只比较一个布尔位，不订阅进度：`playerCore` 每秒会改好几次 `currentTime`，
 *   但那不是「声音归属」的变化，不该走到这条路径上。
 */
export function installAudioFocus(): () => void {
  /*
   * 安装瞬间就以真实状态为起点，而不是一律从 idle 开始：HMR 重挂 / 极端时序下音乐可能
   * 已经在放，若相位仍是 idle，扩展一起播就会走 `idle → plugin`（没有「停音乐」这个动作），
   * 两路声音就叠上了。
   */
  lastLocalSound = localSound()
  phase = lastLocalSound ? 'music' : 'idle'

  const sync = (): void => {
    const now = localSound()
    if (now === lastLocalSound) return
    lastLocalSound = now
    dispatch(now ? 'music-start' : 'music-stop')
  }

  const offPlayer = playerCore.subscribe(sync)
  const offDlna = useDlna.subscribe(sync)

  return () => {
    offPlayer()
    offDlna()
    phase = 'idle'
    lastLocalSound = false
    /*
     * 不清 `views`：这里的 dispose 只发生在 HMR / 应用卸载时，而扩展页那一侧有自己的
     * 注销（组件卸载时调 `unregisterExtensionView`）。在这里清掉的话，HMR 下若
     * PluginWebView 没有重跑 effect，后续的焦点事件就再也推不到那个仍然活着的 webview。
     */
  }
}
