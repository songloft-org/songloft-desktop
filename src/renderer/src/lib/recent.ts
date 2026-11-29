/**
 * 最近播放记录的反查与自愈。
 *
 * 本机偏好 `recentSongIds` 只存 id（上限 200），显示前要按 id 反查歌曲详情。反查会碰到
 * 三种结局，必须**分开对待**：
 *
 * - 200：拿到的歌，按记录顺序排列；
 * - **404**：歌在后端已经不存在（扫描重建 / 文件被删后曲库更新）。这条记录永远查不回来，
 *   留着只会让「最近播放」的计数（按记录数）与列表（按反查成功数）对不上 —— 页头出现
 *   「已加载 180 / 200 首」这种永远补不齐的假缺口。归入 `missing`，调用方把它从记录里清掉；
 * - 其他错误（网络抖动 / 5xx / 未登录）：这一次拿不到，但下次可能拿到。**不算** missing，
 *   也不进 songs（与旧行为一致：列表只显示确认存在的歌），记录保留待重试。
 */
import { ApiError } from '../api/client'
import { mapLimit } from './concurrency'

/** 反查一批最近播放 id 的详情。`missing` 是确认已失效（404）的那部分 id */
export async function resolveRecentSongs<Song>(
  ids: readonly (number | string)[],
  fetchSong: (id: number) => Promise<Song>
): Promise<{ songs: Song[]; missing: number[] }> {
  if (ids.length === 0) return { songs: [], missing: [] }

  const fetched = await mapLimit(ids, 8, async (id) => {
    const numeric = Number(id)
    if (!Number.isFinite(numeric)) return { id: numeric, kind: 'missing' as const, song: null }
    try {
      const song = await fetchSong(numeric)
      return { id: numeric, kind: 'ok' as const, song }
    } catch (error) {
      // 只有「后端明确说没有」（404）才断定记录死了；网络抖动这类维持原记录等重试
      const status = error instanceof ApiError ? error.status : 0
      return {
        id: numeric,
        kind: status === 404 ? ('missing' as const) : ('retry' as const),
        song: null
      }
    }
  })

  const songs: Song[] = []
  const missing: number[] = []
  for (const item of fetched) {
    if (item.kind === 'ok') songs.push(item.song)
    else if (item.kind === 'missing') missing.push(item.id)
  }
  return { songs, missing }
}
