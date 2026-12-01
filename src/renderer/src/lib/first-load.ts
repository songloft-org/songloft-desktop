/**
 * 首屏骨架的统一判定：请求在途且这份列表手上还没有任何数据。
 *
 * ★ 只看 loading 不够：刷新 / 保活切回 / 切排序也会点亮 loading，那时旧列表还在，
 *   骨架一闪会把已读内容抹成灰块。反过来只看 count === 0 会把「真·空歌单」误判成加载中。
 * ★ 调用方传的 count 必须是**原始数据集**长度，不能用搜索过滤后的行数。
 */
export function isFirstLoad(loading: boolean, count: number): boolean {
  return loading && count === 0
}
