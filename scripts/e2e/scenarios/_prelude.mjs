/**
 * 场景共用前置。
 *
 * 1. `OPEN_LIBRARY` 把曲库恢复到「服务器 · 全部 · 列表」的基线。
 *    为什么每场景都要写一遍：库的**看法**（列表 / 缩略图 / 文件夹）存在本机设置里
 *    （usePaneView），`Page.reload` 不会把它清掉。上一个场景点过「文件夹」，下一个场景
 *    进来就还是文件夹 —— 断言会对着 2 行（当前目录自己的歌）报「43 首去哪儿了」。
 *    这类跨场景污染必须由场景自己收口，不能指望 reload。
 *
 * 2. `LOAD_ALL` 把当前列表的分页拉完。长列表一页 30 首，**文件夹树 / 分类浏览都只吃
 *    已加载的那批**；不先拉完，「5 位歌手」会少一位、「摇滚 12 首」会变成 7 首。
 */
export const OPEN_LIBRARY = `(async () => {
  const r = window.__t.click('.nav-item', '曲库')
  if (r !== 'OK') return r

  /*
   * 点完要等 React 把这一页挂上：同一个任务里紧接着查询还看不到 .lib-src
   * （页面槽是首次访问才挂载的）。最多等 6 秒。
   */
  for (let i = 0; i < 60; i += 1) {
    if (window.__t.vis('.lib-src button.active').length) break
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  if (!window.__t.vis('.lib-src button.active').length) return 'NOT_FOUND:library-pane'

  const src = window.__t.textOf('.lib-src button.active')
  if (src !== '服务器') {
    const s = window.__t.click('.lib-src button', '服务器')
    if (s !== 'OK') return s
  }

  /* .vsw 的第一颗是「列表视图」；已经在列表时点它也无副作用 */
  const v = window.__t.click('.vsw button')
  if (v !== 'OK') return v

  window.__t.click('.lib-sub button', '全部')

  /*
   * 页内搜索是曲库页面自己的 state（页面槽保活时切走再回来会留着）：
   * 场景内若不收口，后面所有「全部 43 首」的断言都会对着上一段的搜索结果。
   * 清空按钮只在有关键词时才渲染，没有就什么都不用做。reload 会重置 state，
   * 所以这里只补「同一场景内切页」这一种情况。
   */
  const clear = document.querySelector('button[aria-label="清空曲库搜索"]')
  if (clear) clear.click()

  const page = window.__t.vis('.page-keep')[0]
  if (page) {
    page.scrollTop = 0
    page.dispatchEvent(new Event('scroll', { bubbles: true }))
  }
  return 'OK'
})()`

export const LOAD_ALL = `(async () => {
  const page = () => [...document.querySelectorAll('.page-keep')].find((el) => el.getAttribute('data-hidden') !== 'true')
  for (let i = 0; i < 6; i += 1) {
    const foot = document.querySelector('.lt-foot')
    if (foot && (foot.textContent || '').includes('已经到底了')) return 'OK'
    const more = [...document.querySelectorAll('.lt-foot button')].find((b) => (b.textContent || '').includes('加载更多'))
    if (more) more.click()
    const el = page()
    if (el) {
      el.scrollTop = el.scrollHeight
      el.dispatchEvent(new Event('scroll', { bubbles: true }))
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  return 'OK'
})()`
