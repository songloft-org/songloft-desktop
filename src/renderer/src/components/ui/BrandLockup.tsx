/**
 * 标题栏左侧的品牌锁形：LOGO 图 + `SONGLOFT` 字样。
 *
 * ★ **返回 Fragment，不要包 `<div>`**。两个节点必须直接成为顶栏 flex 行的兄弟，
 *   和 segment 排在同一条 flex line 上。
 *
 *   这条不是洁癖，是 1 像素的教训：音乐面与扩展面原来各手写了一份顶栏，音乐面把
 *   「LOGO + 字样 + 模式切换」多包了一层 `items-center flex flex-none gap-3.5`。
 *   顶栏 `h-11` = 44px 含 1px `border-b` → 内容盒高 43px（奇数），20px 的 LOGO 居中
 *   偏移就是 12.5px（半个像素）。多一层包裹后，中间盒子的高度是**小数**
 *   （segment ≈ 27.4px、字样行高 16.8px），同是 12.5px 的偏移在「小数祖先」链上
 *   被取整到 12，而直接居中在 43px 行里取整到 13 —— 切面时 LOGO 单独跳 1px，
 *   与同行的字样不再同心（字样有字形 hinting，落在同一行像素上看不出来）。
 *
 *   所以：**锁形结构只在本文档里有一份**，要用它的顶栏直接 `<BrandLockup />`，
 *   不要在外面再套 flex 容器。真需要调整，改这里，两个面一起变。
 *
 * ★ 设置页「隐藏程序名」（uiSettings.hideBrandName）开着时只隐藏字样节点，
 *   LOGO 图保留 —— 锁形仍是 Fragment 的直接子节点，隐藏一个不影响布局约束。
 */
import { useSettingsPane } from '@/state/useSettingsPane'

export function BrandLockup() {
  const hideBrandName = useSettingsPane((s) => s.settings.hideBrandName)
  return (
    <>
      <div className="brand-mark bg-[image:var(--logo-url)] bg-center bg-no-repeat bg-contain flex-none h-5 w-5"></div>
      {hideBrandName ? null : (
        <div className="win-logo items-center flex flex-none text-body font-semibold gap-2 whitespace-nowrap">
          SONGLOFT
        </div>
      )}
    </>
  )
}
