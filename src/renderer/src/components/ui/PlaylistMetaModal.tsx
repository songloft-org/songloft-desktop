import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import { Tooltip } from './Tooltip'

/*
 * PlaylistMetaModal：歌单「新建 / 编辑信息」共用的一份弹窗（歌单名 + 描述）。
 * 形态基准是 PlaylistDetail 原内联的「编辑歌单信息」modal（字段、校验、hint、
 * 焦点与键盘行为全部保留）；蒙版 fixed inset-0 盖整个窗口 —— 原来 PlaylistDetail
 * 用 absolute 只盖内容滚动层，窗口其余部分（顶栏/侧栏）蒙不住，属已知缺陷，这里统一修掉。
 */

const IN_CLS =
  'rc-in [&.err]:border-[#D9706B] [&.err]:shadow-[0_0_0_2px_rgba(217,112,107,.13)] bg-surface-2 border-line border-solid border text-ink duration-[120ms] focus:bg-surface focus:border-accent focus:outline-none focus:shadow-[0_0_0_2px_rgba(127,119,221,.13)] text-[10.5px] h-7 placeholder:text-ink-3 px-[9px] py-0 rounded-[7px] transition-all'

const HINT_CLS = 'rc-hint [&.err]:text-[#C8625C] text-ink-3 text-[9.5px] leading-[1.45]'

const BTN_SOFT_CLS =
  'btn-soft [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-surface border-line border-solid border text-ink-2 flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:bg-accent-soft hover:border-accent hover:text-accent px-3 py-[5px] rounded-[14px] transition-all'

const BTN_SOLID_CLS =
  'btn-solid [&_.icon]:h-3 [&_.icon]:w-3 items-center bg-accent border-transparent border-solid border text-white flex duration-[150ms] flex-none text-[10.5px] gap-1.5 hover:brightness-[1.07] px-3 py-[5px] rounded-[14px] shadow-[0_2px_6px_rgba(127,119,221,.3)] transition-all'

export type PlaylistMetaModalProps = {
  /** create = 新建歌单；edit = 编辑歌单信息（标题与保存按钮文案、初始值跟随切换） */
  mode: 'create' | 'edit'
  /** 编辑模式的初始值；创建模式通常传 { name: '', desc: '' } */
  initial: { name: string; desc: string }
  /** 全部歌单名（重名校验用）；不传则跳过重名检查 */
  allNames?: string[]
  /** 校验通过后的落库回调（组件只管收集与校验，发送由调用方做） */
  onSave: (values: { name: string; desc: string }) => void
  onClose: () => void
}

export function PlaylistMetaModal({
  mode,
  initial,
  allNames,
  onSave,
  onClose
}: PlaylistMetaModalProps) {
  const isEdit = mode === 'edit'
  const [name, setName] = useState(initial.name)
  const [desc, setDesc] = useState(initial.desc)
  const [errOn, setErrOn] = useState(false)
  const [hint, setHint] = useState('列表和详情标题都用这个名字，最多 24 个字')
  const nameRef = useRef<HTMLInputElement>(null)

  // 打开即聚焦并全选歌单名（编辑态沿用原 edOpen 口径）
  useEffect(() => {
    nameRef.current?.focus()
    if (isEdit) nameRef.current?.select()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const err = (msg: string) => {
    setErrOn(true)
    setHint(msg)
    nameRef.current?.focus()
  }

  const save = () => {
    const now = name.trim()
    if (!now) return err('歌单名不能为空')
    if (now !== initial.name && (allNames || []).includes(now))
      return err('已经有同名歌单了，换一个')
    onSave({ name: now, desc: desc.trim() })
  }

  return (
    /* 蒙版 fixed：盖住整个窗口（原 PlaylistDetail 内联版是 absolute，只盖内容区） */
    <div
      className="rc-mask open [&.open]:flex items-center bg-[rgba(30,27,48,.26)] hidden inset-0 justify-center p-3.5 fixed z-32"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          save()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          onClose()
        }
      }}
    >
      <div
        className="rc-dialog bg-surface border-line border-solid border flex flex-col gap-[9px] max-w-full pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-[0_20px_48px_rgba(20,18,40,.26)] w-[358px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pl-meta-title"
      >
        <div className="rc-h [&_b]:text-ink [&_b]:text-[13px] [&_b]:font-bold [&_b]:tracking-[.2px] items-center flex justify-between mb-[1px]">
          <b id="pl-meta-title">{isEdit ? '编辑歌单信息' : '新建歌单'}</b>
          <Tooltip content="关闭">
            <button
              className="rc-x [&_.icon]:h-[13px] [&_.icon]:w-[13px] text-ink-3 grid duration-[120ms] h-5.5 hover:bg-surface-2 hover:text-ink place-items-center rounded-[5px] transition-all w-5.5"
              aria-label="关闭"
              onClick={onClose}
            >
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>

        <div className="rc-field flex flex-col gap-1">
          <label className="rc-l text-ink-2 text-[10.5px] font-semibold" htmlFor="pl-meta-name">
            歌单名
          </label>
          <input
            ref={nameRef}
            className={`${IN_CLS}${errOn ? ' err' : ''}`}
            id="pl-meta-name"
            type="text"
            maxLength={24}
            autoComplete="off"
            spellCheck={false}
            placeholder="给这个歌单起个名字"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className={`${HINT_CLS}${errOn ? ' err' : ''}`} id="pl-meta-name-hint">
            {hint}
          </div>
        </div>

        <div className="rc-field flex flex-col gap-1">
          <label className="rc-l text-ink-2 text-[10.5px] font-semibold" htmlFor="pl-meta-desc">
            描述
          </label>
          <input
            className={IN_CLS}
            id="pl-meta-desc"
            type="text"
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            placeholder="一句话说说这个歌单（可以留空）"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
        </div>

        <div className="rc-f [&_.btn-soft]:px-[13px] [&_.btn-soft]:py-[5px] [&_.btn-solid]:px-[13px] [&_.btn-solid]:py-[5px] items-center flex gap-1.5 justify-end mt-[3px]">
          <button className={BTN_SOFT_CLS} onClick={onClose}>
            取消
          </button>
          <button className={BTN_SOLID_CLS} onClick={save}>
            {isEdit ? '保存' : '创建'}
          </button>
        </div>
      </div>
    </div>
  )
}
