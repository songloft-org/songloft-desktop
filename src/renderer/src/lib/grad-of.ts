/**
 * 名字哈希到四张品牌渐变之一（g1..g4）。
 *
 * 同一条目名字在列表行与缩略图卡里必须同色，所以只认字符串、不认对象。
 * 从 LibraryViews 挪进 lib：接 API 后映射层（song-row.ts）也要用它。
 */

/** 名字哈希到四张品牌渐变之一，同一条目名字在列表和缩略图里颜色一致。 */
export function gradOf(key: string): 'g1' | 'g2' | 'g3' | 'g4' {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 4096
  return ('g' + ((h % 4) + 1)) as 'g1' | 'g2' | 'g3' | 'g4'
}
