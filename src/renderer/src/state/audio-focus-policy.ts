/**
 * 「本机这时该谁出声」的**相位机**：音乐 / 扩展 / 都没有。纯函数，不碰 DOM、不碰 store，
 * 因此可以直接单测（与 state/playback-policy 同一条分工）。
 *
 * ★ 为什么值得单独一个模块：真正难的不是「插件一出声就停音乐」，而是**别让两边来回抢**。
 *   三条容易被忽略的时序，全在这里钉住：
 *     1. 音乐被扩展挤停时，会紧接着来一条 `music-stop`（`pause()` 引发）。这一步在相位上
 *        是「plugin 收到了 music-stop」，必须是**空操作** —— 否则我们刚让音乐让路，转头就
 *        告诉扩展「音乐让出来了，你继续」，两路声音又叠在一起。
 *     2. 扩展听从了 `audioFocus` 的通知而自行暂停，会上报一条 `plugin-stop`。此刻相位已是
 *        `music`，同样必须是空操作 —— 否则会被误判成「扩展放完了」，把相位打回 idle。
 *     3. 投送期间本机不出声（`player-core` 的 castBridge 分支根本不给 audio 设 src），
 *        所以那不是一次 `music-start`。这条判断在编排层（它才知道 `casting`），但相位机
 *        必须能被它「跳过事件」而不产生副作用。
 *
 * ★ 相位只有三个，事件只有四个：够用且可穷举。多于这个数量说明有人在把「播放进度」
 *   之类的东西混进来 —— 那不该走这条路。
 */

/** 本机声音此刻归谁：都没在响 / 音乐在响 / 扩展在响 */
export type FocusPhase = 'idle' | 'music' | 'plugin'

/** 驱动相位变化的四件事（都是「起止」这种稀疏事件，不含进度） */
export type FocusEvent = 'music-start' | 'music-stop' | 'plugin-start' | 'plugin-stop'

/**
 * 跨相位时该做的副作用。
 *
 * ★ 只有三种：让音乐停、通知扩展「音乐接管了」、通知扩展「音乐让出来了」。
 *   客户端**不做整页静音**（见 state/audio-focus 的文件头），所以这里没有 mute / unmute。
 */
export type FocusAction = 'pause-music' | 'notify-music' | 'notify-idle'

/**
 * 给定当前相位与一个事件，返回下一相位。没有变化时返回**同一个值**（调用方据此判「无事发生」）。
 *
 * 迁移表（`plugin` 即「扩展正在出声」）：
 *
 * ```
 * idle   --music-start-->  music     idle   --music-stop --->  idle
 * idle   --plugin-start->  plugin    idle   --plugin-stop -->  idle
 * music  --music-start-->  music     music  --music-stop --->  idle
 * music  --plugin-start->  plugin    music  --plugin-stop -->  music
 * plugin --music-start-->  music     plugin --music-stop --->  plugin   ← 注释 1
 * plugin --plugin-start->  plugin    plugin --plugin-stop -->  idle
 * ```
 *
 * 读法：同一相位内的重复事件一律幂等；`plugin` 相位**无视** `music-stop`（那一下是我们
 * 自己为了给它让路才按的暂停）；`music` 相位无视 `plugin-stop`（那是它听了通知自己停的）。
 */
export function nextPhase(phase: FocusPhase, event: FocusEvent): FocusPhase {
  // 扩展抢到声音：无论此刻是 idle 还是 music，它都成为当前出声的那一方
  if (event === 'plugin-start') return 'plugin'
  switch (phase) {
    case 'music':
      /*
       * music + music-start：用户又按了一次播放（或换了首歌），相位不变。
       * music + plugin-stop：扩展听了 audioFocus 自己停了 —— 音乐还在放，什么都不该变。
       * music + music-stop：音乐真的停了 → 让出声音，通知扩展可以恢复。
       */
      return event === 'music-stop' ? 'idle' : 'music'
    case 'plugin':
      /*
       * plugin + music-start：用户（或托盘 / 媒体键 / 扩展自己的宿主调用）让音乐响起来 ——
       * 「后起者胜」，这时轮到扩展让路。
       * plugin + music-stop：**注释 1** —— 这一下多半就是上一条为它按的暂停，忽略。
       * plugin + plugin-stop：扩展自己停了 → 本机安静下来。
       */
      if (event === 'music-start') return 'music'
      if (event === 'plugin-stop') return 'idle'
      return 'plugin'
    default:
      // idle：只有 music-start 能把相位带走（plugin-start 已在上面提前返回）
      return event === 'music-start' ? 'music' : 'idle'
  }
}

/**
 * 跨相位时该做的副作用清单；**同相位返回空数组** —— 这就是防重复与防来回抢的落点。
 *
 * ★ `music → plugin` 只有一个动作 `pause-music`：扩展已经在出声了，不需要再通知它什么。
 *   调用方必须**先把相位切过去，再执行这个动作**（见 state/audio-focus 的 dispatch），
 *   否则 `pause()` 引发的那条 `music-stop` 会被当成用户暂停，当场把声音还给扩展。
 * ★ `idle → plugin` **什么都不做**：音乐本来就没在放，没有可让的（这一格如果写成
 *   `pause-music`，每个扩展一打开就会白弹一条「已暂停音乐」）。
 * ★ `plugin → music` 与 `idle → music` 都要 `notify-music`：扩展可能正放着一个画面，
 *   它需要知道该收手了。`idle → music` 也发，是因为「idle」未必代表扩展没在放
 *   （它可能刚起播、事件还没到），多发一条通知不会造成任何副作用。
 * ★ 回到 `idle` 一律 `notify-idle`：这是「音乐让出来了」，扩展可以自行恢复。
 */
export function focusActions(prev: FocusPhase, next: FocusPhase): FocusAction[] {
  if (prev === next) return []
  if (next === 'music') return ['notify-music']
  if (next === 'idle') return ['notify-idle']
  // next === 'plugin'：只有从 music 过来才有「停下音乐」这件事
  return prev === 'music' ? ['pause-music'] : []
}
