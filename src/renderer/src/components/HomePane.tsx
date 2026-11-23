import { recentAlbums, recentTracks } from '@/lib/data'
import { CoverArt, Icon } from './ui/Icon'

const QUICK =
  'quick [&:hover_.q-ic]:text-accent items-center bg-surface-2 border-line border-solid border flex duration-[150ms] gap-[9px] h-15 hover:bg-accent-soft hover:border-accent min-w-0 overflow-hidden pr-2.5 rounded-lg transition-all'
const QUICK_ART_ICON =
  'q-art q-ic [&_svg]:h-full [&_svg]:w-full flex-none h-15 overflow-hidden relative w-15 [&_.icon]:h-[17px] [&_.icon]:w-[17px] bg-surface text-ink-2 grid duration-[150ms] place-items-center transition-all'
const QUICK_META =
  'q-meta [&_b]:text-ink [&_b]:block [&_b]:text-[11px] [&_b]:font-semibold [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-3 [&_span]:block [&_span]:text-[9.5px] [&_span]:mt-0.5 [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap min-w-0'
const SECTION_HEAD =
  'sec-head [&_.link:hover]:text-accent [&_.link]:text-ink-3 [&_.link]:text-[10px] [&_b]:text-ink [&_b]:text-[11.5px] [&_b]:font-semibold items-baseline flex justify-between mb-2'
const ROW =
  '[&.cur]:bg-accent-soft [&.cur_.ra]:text-accent [&.cur_.rb]:text-accent [&.cur_.rt]:text-accent [&.cur_.rt]:font-semibold [&_.ra]:text-ink-3 [&_.ra]:flex-none [&_.ra]:text-[10px] [&_.ra]:overflow-hidden [&_.ra]:text-ellipsis [&_.ra]:whitespace-nowrap [&_.ra]:w-24 [&_.rb]:text-ink-3 [&_.rb]:flex-1 [&_.rb]:text-[10px] [&_.rb]:text-ellipsis [&_.rb]:min-w-0 [&_.rb]:overflow-hidden [&_.rb]:whitespace-nowrap [&_.rd]:text-ink-3 [&_.rd]:flex-none [&_.rd]:text-[9.5px] [&_.rd]:tabular-nums [&_.rd]:text-right [&_.rd]:w-6.5 [&_.rt]:text-ink-2 [&_.rt]:flex-[1.5] [&_.rt]:text-[11px] [&_.rt]:min-w-0 [&_.rt]:overflow-hidden [&_.rt]:text-ellipsis [&_.rt]:whitespace-nowrap items-center flex gap-[9px] h-7 hover:bg-surface-2 px-1.5 py-0 rounded-[5px]'

export function HomePane({ onRandom }: { onRandom: () => void }) {
  return (
    <div
      className="content home on [&.home]:flex-col gap-3.5 [&[data-gview='grid']_.lt]:hidden [&[data-gview='grid']_.sgv]:flex [&_.sgv]:hidden flex-1 overflow-hidden relative"
      data-pane="home"
    >
      <div className="home-head items-end flex flex-none gap-4 justify-between">
        <div>
          <div className="hh-title text-ink text-[16px] font-bold tracking-[.2px]">
            晚上好，Edwin
          </div>
          <div className="hh-sub text-ink-3 text-[10.5px] mt-[3px]">
            今天想听点什么？你最近常听 林志颖、不才、草东没有派对
          </div>
        </div>
        <button
          className="btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface border-line border-solid border text-ink-2 flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:bg-accent-soft hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] transition-all"
          onClick={onRandom}
        >
          <Icon name="i-shuffle" />
          随机播放
        </button>
      </div>

      <div className="quick-row grid flex-none gap-2.5 grid-cols-4">
        <div className={QUICK}>
          <div className="q-art [&_svg]:h-full [&_svg]:w-full flex-none h-15 overflow-hidden relative w-15">
            <CoverArt />
            <span className="q-play [&_.icon]:fill-current [&_.icon]:h-2 [&_.icon]:stroke-none [&_.icon]:w-2 bg-[rgba(0,0,0,.58)] bottom-1 text-white grid h-4 place-items-center absolute rounded-full right-1 w-4">
              <Icon name="i-play" />
            </span>
          </div>
          <div className={QUICK_META}>
            <b>夜航星</b>
            <span>继续播放 · 1:24 / 4:32</span>
          </div>
        </div>
        {[
          { icon: 'i-heart', title: '我的收藏', sub: '214 首 · 12.4 GB' },
          { icon: 'i-clock', title: '最近播放', sub: '近 7 天 · 46 首' },
          { icon: 'i-list-music', title: '我的歌单', sub: '14 个歌单' }
        ].map((q) => (
          <div key={q.title} className={QUICK}>
            <div className={QUICK_ART_ICON}>
              <Icon name={q.icon} />
            </div>
            <div className={QUICK_META}>
              <b>{q.title}</b>
              <span>{q.sub}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="home-cols [align-items:start] grid flex-1 gap-5.5 grid-cols-[1fr_168px] min-h-0">
        <section className="hsec flex flex-col min-w-0">
          <div className={SECTION_HEAD}>
            <b>最近播放</b>
            <button className="link">查看全部</button>
          </div>
          <div className="rhead [&_.c-a]:flex-none [&_.c-a]:w-24 [&_.c-art]:flex-none [&_.c-art]:w-6 [&_.c-b]:flex-1 [&_.c-b]:min-w-0 [&_.c-d]:flex-none [&_.c-d]:text-right [&_.c-d]:w-6.5 [&_.c-t]:flex-[1.5] [&_.c-t]:min-w-0 [&_span]:text-ink-3 [&_span]:text-[9px] [&_span]:tracking-[.4px] [&_span]:whitespace-nowrap items-center flex gap-[9px] h-[15px] mb-[3px] px-1.5 py-0">
            <span className="c-art"></span>
            <span className="c-t">歌曲</span>
            <span className="c-a">歌手</span>
            <span className="c-b">专辑</span>
            <span className="c-d">时长</span>
          </div>
          <div className="rlist flex flex-col gap-[1px] overflow-hidden">
            {recentTracks.map((t, i) => (
              <div key={t.title} className={`rrow ${ROW}${i === 0 ? ' cur' : ''}`}>
                <span className={`r-art ${t.cover} flex-none h-6 rounded w-6`}></span>
                <span className="rt">{t.title}</span>
                <span className="ra">{t.artist}</span>
                <span className="rb">{t.album}</span>
                <span className="rd">{t.duration}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="hsec flex flex-col min-w-0">
          <div className={SECTION_HEAD}>
            <b>最近加入</b>
            <button className="link">本地曲库</button>
          </div>
          <div className="alb-grid grid gap-x-2 gap-y-[9px] grid-cols-2">
            {recentAlbums.map((a) => (
              <div
                key={a.title}
                className="alb [&:hover_.alb-cover]:shadow-[0_6px_16px_rgba(40,35,80,.2)] [&_b]:text-ink [&_b]:block [&_b]:text-[10.5px] [&_b]:font-semibold [&_b]:mt-1 [&_b]:overflow-hidden [&_b]:text-ellipsis [&_b]:whitespace-nowrap [&_span]:text-ink-3 [&_span]:block [&_span]:text-[9.5px] [&_span]:leading-[1.35] [&_span]:mt-0 [&_span]:overflow-hidden [&_span]:text-ellipsis [&_span]:whitespace-nowrap min-w-0"
              >
                <div
                  className={`alb-cover ${a.cover} [&_.icon]:bottom-[5px] [&_.icon]:text-[rgba(255,255,255,.85)] [&_.icon]:h-3 [&_.icon]:absolute [&_.icon]:right-[5px] [&_.icon]:w-3 after:bg-[radial-gradient(circle_at_68%_18%,rgba(255,255,255,.3),transparent_62%)] after:content-[''] after:inset-0 after:absolute aspect-square duration-[150ms] overflow-hidden relative rounded-[7px] shadow-[0_3px_10px_rgba(40,35,80,.1)] transition-all`}
                >
                  <Icon name="i-disc" />
                </div>
                <b>{a.title}</b>
                <span>{a.artist}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
