/**
 * 手动检索歌词的弹窗：改歌名 / 歌手 → 去公共歌词库（LRCLIB）搜 → 命中就装上。
 *
 * ★ 为什么需要这条手工通路：自动补齐按**标签里的歌名**去查，而下载来的歌名常带
 *   一堆后缀（`Wonderful U(Demo Version)-《圆》英语版`）—— 库里只有干净歌名
 *   （`Wonderful U`），自动那条路必然落空。让人改一改再搜，是唯一可靠的办法。
 * ★ 库里的中文条目多以**繁体**收录，所以查询侧还会做简繁折算（见 shared 的
 *   lyricsQueryVariants）—— 用户照抄简体歌名也能搜到。
 * ★ 编辑**只用于本次检索**：不改文件标签、不改服务器数据。命中结果会按原查询键
 *   也缓存一份（见 state/song-metadata 的 searchLyricsManually），所以下次自动
 *   补齐按原键查时直接命中。
 *
 * 弹窗骨架与 ConfirmDialog 同一家（portal 到 .win、ESC / 点蒙版关闭、底部右对齐按钮）。
 */

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import type { Song } from '@shared/types'

import { Icon } from './ui/Icon'
import { useWinHost } from './ui/win-host'
import { searchLyricsManually } from '@/state/song-metadata'
import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import { toast } from '@/state/useToasts'

export function ManualLyricSearch({ song, onClose }: { song: Song; onClose: () => void }) {
  const { ref, host } = useWinHost<HTMLDivElement>()
  const [title, setTitle] = useState(song.title)
  const [artist, setArtist] = useState(song.artist ?? '')
  const [album, setAlbum] = useState(song.album ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 蒙版 portal 到 .win：切面时自行关闭，避免盖在新界面上
  useCloseOnSurfaceChange(onClose)
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  const search = async (): Promise<void> => {
    const trimmedTitle = title.trim()
    if (!trimmedTitle || busy) return
    setBusy(true)
    setError(null)
    try {
      const ok = await searchLyricsManually(song, {
        title: trimmedTitle,
        artist: artist.trim() || null,
        album: album.trim() || null,
        duration: song.duration > 0 ? song.duration : null
      })
      if (ok) {
        toast('已应用歌词', 'success')
        onClose()
      } else {
        setError('没找到歌词。试试去掉歌名里的版本后缀，或换成库里的写法。')
      }
    } catch {
      setError('检索失败，检查网络后再试。')
    } finally {
      setBusy(false)
    }
  }

  const field = (
    label: string,
    value: string,
    onChange: (next: string) => void,
    placeholder: string
  ): React.ReactNode => (
    <label className="flex flex-col gap-1">
      <span className="text-label text-ink-3">{label}</span>
      <input
        className="rsm-input"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )

  const dialog = (
    <div
      ref={ref}
      className="rc-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 absolute z-40"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose()
      }}
    >
      <div
        className="modal-panel w-[380px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mls-title"
      >
        <div className="items-center flex gap-2">
          <b id="mls-title" className="flex-1 text-title font-bold text-ink tracking-[.2px]">
            查找歌词
          </b>
          <button className="modal-close" title="关闭" onClick={onClose}>
            <Icon name="i-close" />
          </button>
        </div>

        <div className="text-label leading-[1.55] text-ink-2">
          公共歌词库里的歌名常与本地标签不同（版本后缀、简繁差异）。
          改成库里的写法再搜，命中率高得多。
          <div className="mt-2.5 flex flex-col gap-2">
            {field('歌名', title, setTitle, '例如：Wonderful U')}
            {field('歌手', artist, setArtist, '例如：AGA')}
            {field('专辑（可选）', album, setAlbum, '留空也能搜')}
          </div>
          {error ? <div className="mt-2 text-danger">{error}</div> : null}
        </div>

        <div className="flex flex-none justify-end gap-1.5">
          <button className="ext-btn" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="ext-btn" onClick={() => void search()} disabled={busy}>
            {busy ? (
              <>
                <Icon name="i-refresh" className="h-3 w-3 animate-spin" />
                检索中
              </>
            ) : (
              '搜索'
            )}
          </button>
        </div>
      </div>
    </div>
  )

  // host 尚未解析时（首帧）就地渲染——useLayoutEffect 已在绘制前补上 portal
  return host ? createPortal(dialog, host) : dialog
}
