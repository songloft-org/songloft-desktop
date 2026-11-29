import { useEffect, useState } from 'react'
import { useCloseOnSurfaceChange } from '@/state/useSurfaceClose'
import { createPortal } from 'react-dom'
import type { RegistrySource } from '@/lib/extensions'
import { useWinHost } from './ui/win-host'
import { Icon } from './ui/Icon'
import { Tooltip } from './ui/Tooltip'

/** 添加行新源：名称可留空（从地址域名推导），地址必填 */
function nameFor(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return '自定义源'
  }
}

/**
 * 管理订阅源弹窗（扩展商店「订阅源」按钮打开）。结构对齐真实产品：
 * 「GitHub 发现」特殊卡（无地址，配 Token，不回填只显末尾四位）+ 常规源卡
 * （开关 / 地址 / 私有源 Token / 删除）+ 底部添加行 + 口径说明 + 取消/保存。
 * 草稿在弹窗内改动，「保存」才落回父级状态，「取消」/ESC/点蒙版全部丢弃。
 * 弹窗范式与 ExtDetailModal 同一家（rc-mask + portal 到 .win）。
 */
export function RegistrySourcesModal({
  sources,
  onSave,
  onClose
}: {
  sources: RegistrySource[]
  onSave: (next: RegistrySource[]) => void
  onClose: () => void
}) {
  // 蒙版 portal 到 .win：切面时自行关闭，避免盖在新界面上
  useCloseOnSurfaceChange(onClose)
  const { ref, host } = useWinHost<HTMLDivElement>()
  // 草稿：深拷贝一份在弹窗里改，保存才生效。「全部订阅源」是聚合档不是真源，
  // 不进卡片也不可改，保存时原样带回
  const [draft, setDraft] = useState<RegistrySource[]>(() =>
    sources.filter((s) => s.id !== 'all').map((s) => ({ ...s }))
  )
  // Token 输入是「留空 = 不修改」：与 tokenTail 分开记，保存时非空才覆盖末尾四位
  const [tokens, setTokens] = useState<Record<string, string>>({})
  const [newName, setNewName] = useState('')
  const [newUrl, setNewUrl] = useState('')

  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [onClose])

  const patch = (id: string, p: Partial<RegistrySource>) =>
    setDraft((prev) => prev.map((s) => (s.id === id ? { ...s, ...p } : s)))

  const addSource = () => {
    const url = newUrl.trim()
    if (!/^https?:\/\//.test(url)) return
    const name = newName.trim() || nameFor(url)
    setDraft((prev) => [
      ...prev,
      {
        id: `src-${Date.now()}`,
        name,
        desc: url,
        match: name,
        url,
        enabled: true
      }
    ])
    setNewName('')
    setNewUrl('')
  }

  const save = () => {
    const all = sources.find((s) => s.id === 'all')
    onSave([
      ...(all ? [{ ...all }] : []),
      ...draft.map((s) => {
        const token = tokens[s.id]?.trim()
        return token ? { ...s, token, tokenTail: token.slice(-4) } : s
      })
    ])
    onClose()
  }

  const dialog = (
    <div
      ref={ref}
      className="rc-mask items-center bg-[rgba(30,27,48,.26)] flex inset-0 justify-center p-3.5 absolute z-40"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose()
      }}
    >
      {/* 本体 overflow-hidden 不滚：可滚的只有中段 .rsm-body（见 theme.css 注释），
          页头 / 添加行 / 按钮组固定常显 */}
      <div
        className="exd-dialog rsm-dialog bg-surface border-line border-solid border flex flex-col gap-2.5 max-h-full max-w-full overflow-hidden pb-[13px] pt-[15px] px-[17px] rounded-xl shadow-[0_20px_48px_rgba(20,18,40,.26)] w-[537px]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rsm-title"
      >
        <div className="flex flex-none items-center gap-2 mb-[1px]">
          <b id="rsm-title" className="flex-1 text-[13px] font-bold text-ink tracking-[.2px]">
            管理订阅源
          </b>
          <Tooltip content="关闭">
            <button
              className="grid h-5.5 w-5.5 place-items-center rounded-[5px] text-ink-3 duration-[120ms] transition-all hover:bg-surface-2 hover:text-ink [&_.icon]:h-[13px] [&_.icon]:w-[13px]"
              onClick={onClose}
            >
              <Icon name="i-close" />
            </button>
          </Tooltip>
        </div>

        {/* 中段可滚区：源卡片 + 口径说明；滚动条样式与播放器共用一套。
            -mx 吃掉弹窗左右 padding，让竖条贴到弹窗边框内缘，px 补回内容间距 */}
        <div className="rsm-body -mx-[17px] px-[17px]">
          {draft.map((s) => (
            <div key={s.id} className={`rsm-card${s.special ? ' special' : ''}`}>
              <div className="items-center flex gap-2">
                <Tooltip content={s.enabled ? '停用该源' : '启用该源'}>
                  <button
                    className={`rsm-sw${s.enabled ? ' on' : ''}`}
                    role="switch"
                    aria-checked={s.enabled}
                    onClick={() => patch(s.id, { enabled: !s.enabled })}
                  ></button>
                </Tooltip>
                <span className="rsm-name text-ink">{s.name}</span>
                {s.special ? <span className="rsm-sub">参与聚合搜索</span> : null}
                {s.tokenTail ? (
                  <span className="rsm-badge">Token 已配置 · 末尾 {s.tokenTail}</span>
                ) : null}
                <span className="flex-1"></span>
                {!s.special ? (
                  <Tooltip content={`删除 ${s.name}`}>
                    <button
                      className="grid h-5.5 w-5.5 place-items-center rounded-[5px] text-ink-3 duration-[120ms] transition-all hover:bg-[rgba(200,98,92,.1)] hover:text-[#C8625C] [&_.icon]:h-[13px] [&_.icon]:w-[13px]"
                      onClick={() => setDraft((prev) => prev.filter((x) => x.id !== s.id))}
                    >
                      <Icon name="i-trash" />
                    </button>
                  </Tooltip>
                ) : null}
              </div>
              {s.special ? (
                <>
                  <input
                    className="rsm-input"
                    placeholder={
                      s.tokenTail
                        ? `已配置（末尾 ${s.tokenTail}），留空表示不修改`
                        : 'GitHub Token（可选）'
                    }
                    value={tokens[s.id] ?? ''}
                    onChange={(ev) => setTokens((prev) => ({ ...prev, [s.id]: ev.target.value }))}
                  />
                  <p className="rsm-note">
                    这一档没有订阅源地址，按 GitHub 上的 songloft-plugin topic
                    搜仓库，再逐个核对清单与 release。匿名访问每小时只有 60
                    次（一页发现就可能用光），配上 Token 提到 5000 次；Token
                    保存在当前连接的服务器上，连接它的客户端共用一份，出于安全不回填、只显示末尾四位。
                  </p>
                </>
              ) : (
                <>
                  <input
                    className="rsm-input"
                    value={s.url ?? ''}
                    placeholder="订阅源地址"
                    onChange={(ev) => patch(s.id, { url: ev.target.value })}
                  />
                  <input
                    className="rsm-input"
                    placeholder="私有源 Token（公开源留空）"
                    value={tokens[s.id] ?? ''}
                    onChange={(ev) => setTokens((prev) => ({ ...prev, [s.id]: ev.target.value }))}
                  />
                </>
              )}
            </div>
          ))}

          <p className="rsm-note">
            地址就是这个源的身份（后端拿它匹配条目、查它自己的 Token），改地址等于换一个源。Token
            非空的源按私有源处理：它的条目下载时会带上 Bearer
            认证。停用的源不参与「全部订阅源」的聚合搜索，但单独选中它仍然能看。
          </p>
        </div>

        {/* 添加行：名称可留空（从地址推导），地址必填 */}
        <div className="flex flex-none gap-1.5">
          <input
            className="rsm-input flex-1"
            placeholder="新源的名称（可留空）"
            value={newName}
            onChange={(ev) => setNewName(ev.target.value)}
          />
          <input
            className="rsm-input flex-[2]"
            placeholder="新源的地址，如 https://example.com/registry.json"
            value={newUrl}
            onChange={(ev) => setNewUrl(ev.target.value)}
          />
          <Tooltip content="添加一个订阅源">
            <button
              className="ext-btn"
              onClick={addSource}
              disabled={!/^https?:\/\//.test(newUrl.trim())}
            >
              <Icon name="i-plus" />
              添加
            </button>
          </Tooltip>
        </div>

        <div className="flex flex-none justify-end gap-1.5">
          <button className="ext-btn" onClick={onClose}>
            取消
          </button>
          <button className="ext-btn rsm-save" onClick={save}>
            保存
          </button>
        </div>
      </div>
    </div>
  )

  // host 尚未解析时（首帧）就地渲染——useLayoutEffect 已在绘制前补上 portal
  return host ? createPortal(dialog, host) : dialog
}
