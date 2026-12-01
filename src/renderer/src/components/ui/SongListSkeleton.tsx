import { CARD, CV, GS_FLOW, LT_FLOW, ROW } from '@/lib/wbui'
import { FROW, FS_SONGS } from '@/components/LibraryViews'

export type SkeletonView = 'list' | 'grid' | 'fold'

const LIST_ROWS = 9
const GRID_CARDS = 12
const FOLD_DIRS = 4
const FOLD_SONGS = 4

/** 扫光块：几何由 style 给（宽度逐行抖动），颜色与动画全在 .skel-b 语义类里 */
function Bar({ w, h }: { w: string; h?: number }) {
  return <i aria-hidden="true" className="skel-b block" style={{ height: h ?? 10, width: w }} />
}

/** 列表骨架：复用 LT_FLOW 的列宽常量与 ROW 的真实行高，列槽与真实行一一对应 */
function ListSkeleton() {
  return (
    <div className={LT_FLOW} data-skeleton="list">
      <div
        className="lt-head items-center flex flex-none gap-[var(--row-gap)] h-4 mb-0.5 px-1.5"
        aria-hidden="true"
      >
        <span className="c-n"></span>
        <span className="c-a"></span>
        <span className="c-t">
          <Bar w="36px" />
        </span>
        <span className="c-r">
          <Bar w="44px" />
        </span>
        <span className="c-b">
          <Bar w="40px" />
        </span>
        <span className="c-x"></span>
        <span className="c-d"></span>
      </div>
      {Array.from({ length: LIST_ROWS }, (_, i) => (
        <div className={ROW} key={i} aria-hidden="true">
          <span className="c-n">
            <Bar w="55%" />
          </span>
          <span className="c-a skel-b"></span>
          <span className="c-t">
            <Bar w={i % 3 === 0 ? '72%' : '48%'} />
          </span>
          <span className="c-r">
            <Bar w="68%" />
          </span>
          <span className="c-b">
            <Bar w="56%" />
          </span>
          <span className="c-x">
            <Bar w="78%" />
          </span>
          <span className="c-d">
            <Bar w="64%" />
          </span>
        </div>
      ))}
    </div>
  )
}

/** 缩略图骨架：GS_FLOW 的列数、CARD/CV 的封面比例都与真实卡片一致 */
function GridSkeleton() {
  return (
    <div className={GS_FLOW} data-skeleton="grid">
      {Array.from({ length: GRID_CARDS }, (_, i) => (
        <div className={CARD} key={i} aria-hidden="true">
          <div className={CV}>
            <i className="skel-b absolute inset-0"></i>
          </div>
          <div className="flex flex-col gap-[5px] pt-[5px]">
            <Bar w={i % 4 === 0 ? '82%' : '64%'} />
            <Bar w="46%" h={9} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** 文件夹骨架：面包屑 + 目录行（FROW）+ 当前目录歌行（FS_SONGS），几何与真实目录树同源 */
function FoldSkeleton() {
  return (
    <div data-skeleton="fold">
      <div
        className="fnav items-center flex flex-none gap-[7px] h-[23px] mb-[1px]"
        aria-hidden="true"
      >
        <span className="fnav-up skel-b grid flex-none h-[19px] rounded-ctl w-[19px]"></span>
        <Bar w="88px" />
      </div>
      <div className="skel-fold-body">
        <div className="skel-fold-tree">
          {Array.from({ length: FOLD_DIRS }, (_, i) => (
            <div className={FROW} key={i} aria-hidden="true">
              <span className="fcvt skel-b"></span>
              <span className="fico skel-b"></span>
              <span className="fnm">
                <Bar w={i % 2 === 0 ? '96px' : '64px'} />
              </span>
              <span className="fmeta">
                <Bar w="72px" />
              </span>
            </div>
          ))}
          <div className={FS_SONGS}>
            {Array.from({ length: FOLD_SONGS }, (_, i) => (
              <div className="lt-row" key={i} aria-hidden="true">
                <span className="c-n">
                  <Bar w="55%" />
                </span>
                <span className="c-a skel-b"></span>
                <span className="c-t">
                  <Bar w="62%" />
                </span>
                <span className="c-r">
                  <Bar w="68%" />
                </span>
                <span className="c-b">
                  <Bar w="56%" />
                </span>
                <span className="c-x">
                  <Bar w="78%" />
                </span>
                <span className="c-d">
                  <Bar w="64%" />
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/** 通用列表骨架屏：仅在首屏、手上没有任何数据时挂载；扫光与主题换肤共用同一套令牌 */
export function SongListSkeleton({ view }: { view: SkeletonView }) {
  return (
    <div className="skel-root flex-1" aria-busy="true" aria-label="列表加载中">
      {view === 'grid' ? <GridSkeleton /> : view === 'fold' ? <FoldSkeleton /> : <ListSkeleton />}
    </div>
  )
}
