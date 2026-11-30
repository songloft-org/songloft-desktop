/**
 * 播放失败时的**策略**：时限、退避、换几次、怎么判定「这个音源不行」—— 纯函数，不碰 DOM、
 * 不碰 store、不读设置，因此可以直接单测。
 *
 * ★ 为什么值得单独一个模块：这一块全是「数字与顺序」的判断，而它的错误症状**不会报错**
 *   （给少了 = 慢源被自己掐死；给多了 = 用户盯一个不动的播放条；阈值写反 = 明明在换源却
 *   直接跳下一首）。player-core 里剩下的是接线，策略在这里被几条断言钉住。
 *
 * ★ 与 state/play-order、state/queue-ops 同一条分工：核心（player-core）只负责「把决定
 *   落到 audio 上」，决定本身要能脱离声音与窗口被验证。
 */

import type { Song } from '@shared/types'

/** 比较时限 / 次数只需要 song.type（local 与网络源走两套预算） */
type Subject = Pick<Song, 'type'>

/**
 * 起播后多久还没出声，就认定这个音源不行。
 *
 * ★ 首次给 12 秒：慢插件解析本来就要 9 秒上下（后端注释里写着「B站 music/url 解析要 ~9s」），
 *   早先那个 3 秒等于给慢源判了死刑 —— 每次都被我们自己的表掐断，然后重发一次同样慢的请求，
 *   四次尝试全部撞死在同一个地方。HTMLAudioElement 不像 libmpv / 小爱音箱那样有「几秒无数据
 *   就断连」的硬上限，给足时间是**没有代价**的。
 * ★ 换源之后（attempt ≥ 1）给 8 秒：解析路径没变，重来一次通常一样慢，但也不能再回到 3 秒。
 */
const FIRST_ATTEMPT_TIMEOUT_MS = 12_000
const RETRY_ATTEMPT_TIMEOUT_MS = 8_000

/** 本地文件读不出来：只再试一次，而且很快就该有结论（IO 抖动而已） */
const LOCAL_ATTEMPT_TIMEOUT_MS = 5_000

/**
 * 第 N 次换源前的等待（N = 1, 2, 3），**递增**。
 *
 * ★ 为什么必须等：后端解析失败时只是**同步**回一个 502，真正的换源是**后台**做的
 *   （`serveRemote` 里的 AsyncReassign：跨插件找候选、候选之间还有 3s 间隔、成功后才回写
 *   数据库）。刚报错就重发，命中的几乎必然是同一个还没被换掉的坏源 —— 以前那四次「切换
 *   音源」大多是这样白白烧掉的。递增的等待正是留给它落地的时间。
 * ★ 为什么不能更久：再长用户就是在盯一个不动的播放条。三条加起来最坏也就十来秒。
 */
const SOURCE_SWITCH_BACKOFF_MS = [2_000, 4_000, 6_000]

/** 本地文件没有「换源」这回事，重试只是确认不是瞬时抖动，等半秒就够 */
const LOCAL_SWITCH_BACKOFF_MS = 500

/**
 * 一次收听最多**切换**几次音源（首次要来的那个不算）。切满还不出声就跳到下一首。
 *
 * ★ 最坏总时长 ≈ 12 + 2+8 + 4+8 + 6+8 = 48s，只有「后端一直挂着不回应」才会走到；
 *   真到那一步前面的连续失败计数也会先把它拦下来。
 */
const MAX_SOURCE_SWITCHES = 3

/** 本地文件没有别的音源可换：读不出来只再试一次（确认不是瞬时 IO 抖动） */
const MAX_LOCAL_PLAY_ATTEMPTS = 2

/**
 * 连续几首都切满仍不出声，就**终止播放**（不再一首首往下跳）。
 *
 * ★ 判据是「连续」：中间只要有一首真的出声了，计数就归零（见 player-core 的 markPlayed）。
 * ★ 3 首：最常见的那条路（后端直接 4xx/502 快速失败）每首只花十来秒，三首就是半分钟以上
 *   没有任何声音 —— 足够了；真遇上后端一直挂着不回应，本来就该由用户在底栏那句话上叫停。
 */
export const MAX_CONSECUTIVE_FAILURES = 3

/** 这一次收听最多试几个音源（首次 + 切换） */
export function maxAttemptsFor(song: Subject): number {
  return song.type === 'local' ? MAX_LOCAL_PLAY_ATTEMPTS : MAX_SOURCE_SWITCHES + 1
}

/**
 * 底栏此刻该说的那句话（进度性的、不判死的那句）。
 *
 * ★ `attempt` 是「正在试第几个音源」（0 = 首次要来的那个）：首次说「正在获取」；之后每一次
 *   都是上一次失败了换来的，所以直说「播放失败，正在切换第 N 个音源」。
 * ★ 本地文件没有「音源」可切换，别给它安一个不存在的动作。
 */
export function loadingText(song: Subject, attempt: number): string {
  if (song.type === 'local') {
    return attempt === 0 ? '正在读取音频文件…' : '播放失败，正在重试…'
  }
  return attempt === 0 ? '正在获取音源…' : `播放失败，正在切换第 ${attempt + 1} 个音源…`
}

/** 这一次尝试最多等多久（本地文件与网络源、首次与换源的预算都不同，见上面三条常量） */
export function sourceTimeoutFor(song: Subject, attempt: number): number {
  if (song.type === 'local') return LOCAL_ATTEMPT_TIMEOUT_MS
  return attempt === 0 ? FIRST_ATTEMPT_TIMEOUT_MS : RETRY_ATTEMPT_TIMEOUT_MS
}

/** 第 `nextAttempt` 次尝试之前要等多久（见 SOURCE_SWITCH_BACKOFF_MS；越界钳到最后一档） */
export function sourceSwitchBackoffFor(song: Subject, nextAttempt: number): number {
  if (song.type === 'local') return LOCAL_SWITCH_BACKOFF_MS
  const index = Math.min(nextAttempt - 1, SOURCE_SWITCH_BACKOFF_MS.length - 1)
  return SOURCE_SWITCH_BACKOFF_MS[Math.max(0, index)]
}

/** `MediaError.code` → 一句能放在播放条上短话（底栏那一行放不下完整原因） */
export function describeMediaError(code: number | undefined): string {
  switch (code) {
    case 2:
      return '网络中断'
    case 3:
      return '音频无法解码'
    case 4:
      return '源不可用或无法解码'
    default:
      return '资源加载失败'
  }
}

/**
 * `play()` 被拒时，那句 message 属于哪一类。
 *
 * ★ 两类都**不该**算成「这个音源不行」：
 *   · `NotAllowedError` 只会在「没有用户手势」时出现，属程序问题 —— 换个地址照样被拦；
 *   · `AbortError` / `interrupted` 是**更新的加载**把它打断了（切歌 / 换源 / 用户按暂停），
 *     算成失败会白扣一次尝试次数，还会让新歌一开播就顶着上一首的「无法播放」。
 * ★ 判断只能靠 message：Chromium 不为这几个情形给独立字段，name 在不同版本间也不稳。
 */
export type PlayRejection = 'not-allowed' | 'aborted' | 'failed'

export function classifyPlayRejection(message: string): PlayRejection {
  if (message.includes('NotAllowed')) return 'not-allowed'
  if (message.includes('Abort') || message.includes('interrupted')) return 'aborted'
  return 'failed'
}

/**
 * 媒体元素报的这个 error，要不要算到**当前这一首**头上。
 *
 * 两件「不是这个音源的错」：
 *   1. 换源时旧地址的失败会迟到（浏览器对「换了 src 之后旧资源报错」没有约定）——
 *      拿 `expectedSrc` 做闸门，免得把旧地址的失败算到新地址头上（症状是刚换到新地址就
 *      立刻又切一次，连切两次白烧一个音源）。HLS 通道下 `audio.src` 是 MSE 给的 `blob:`，
 *      与逻辑地址比不出东西，那条路的致命错误由 hls.js 自己报；
 *   2. `code === 1`（MEDIA_ERR_ABORTED）是**我们自己**中止的（换 src / 切歌 / 暂停），
 *      重试换地址时几乎必然出现一次，算成失败会把整条重试链一次烧掉。
 */
export function isCurrentSourceError(input: {
  code: number | undefined
  expectedSrc: string
  actualSrc: string
  hlsActive: boolean
}): boolean {
  if (!input.hlsActive && input.expectedSrc && input.actualSrc !== input.expectedSrc) return false
  if (input.code === 1) return false
  return true
}

/** 一次失败之后该干什么 */
export interface FailureDecision {
  /** switch = 退避后再要一次地址；give-up = 这一首判死（写红字）；stop = 连续多首，终止播放 */
  action: 'switch' | 'give-up' | 'stop'
  /** 下一次尝试的序号（只对 switch 有意义） */
  nextAttempt: number
  /** 更新后的「连续几首切满仍不出声」计数 —— 调用方要把它写回模块级变量 */
  consecutiveFailures: number
}

/**
 * 失败之后的去向。
 *
 * ★ 换源阈值先判、连续失败后判：切满 3 次仍不出声才算「这一首失败」，凑够连续 3 首才终止。
 * ★ `give-up` 与 `stop` 的差别只在文案与是否继续跳下一首：前者是「这首歌的源坏了」，
 *   后者是「整条路断了」（后端不可达 / 音源配置全失效）—— 继续往下跳只会把队列刷完。
 */
export function decideAfterFailure(
  song: Subject,
  attempt: number,
  consecutiveFailures: number
): FailureDecision {
  const nextAttempt = attempt + 1
  if (nextAttempt < maxAttemptsFor(song)) {
    return { action: 'switch', nextAttempt, consecutiveFailures }
  }
  const failed = consecutiveFailures + 1
  return {
    action: failed >= MAX_CONSECUTIVE_FAILURES ? 'stop' : 'give-up',
    nextAttempt,
    consecutiveFailures: failed
  }
}
