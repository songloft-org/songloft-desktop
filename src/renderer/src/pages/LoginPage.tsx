import { useEffect, useState } from 'react'

import { PageHeader } from '@/components/PageHeader'
import { Icon } from '@/components/ui/Icon'
import { useAuth } from '@/state/useAuth'
import { useUi } from '@/state/useUi'

/**
 * 登录 / 选择服务器。
 *
 * ★ 它是**一个目的地**，不是没登录时的默认落点 —— 默认落点是免登录的主界面
 *   （只听本机文件），所以这一页左上角必须有「返回」。
 * ★ 「存着凭据的服务器」一点直进：本机还留着 token 的那几台不必再输密码。
 */
export function LoginPage() {
  const servers = useAuth((state) => state.servers)
  const accounts = useAuth((state) => state.username)
  const status = useAuth((state) => state.status)
  const busy = useAuth((state) => state.busy)
  const error = useAuth((state) => state.error)
  const login = useAuth((state) => state.login)
  const probe = useAuth((state) => state.probe)
  const refreshServers = useAuth((state) => state.refreshServers)
  const switchServer = useAuth((state) => state.switchServer)
  const forgetServer = useAuth((state) => state.forgetServer)
  const closeLogin = useAuth((state) => state.closeLogin)
  const navigate = useUi((state) => state.navigate)

  const [url, setUrl] = useState('http://localhost:58091')
  const [username, setUsername] = useState('admin')
  const [password, setPassword] = useState('')
  const [probing, setProbing] = useState(false)
  const [probeResult, setProbeResult] = useState<string | null>(null)

  useEffect(() => {
    void refreshServers()
  }, [refreshServers])

  const doProbe = async () => {
    const target = url.trim().replace(/\/+$/, '')
    if (!target) return
    setProbing(true)
    setProbeResult(null)
    try {
      const result = await probe(target)
      setProbeResult(
        result.ok
          ? `可达${result.version ? ` · v${result.version}` : ''}${result.healthy ? '' : ' · 健康检查未通过'}（${result.elapsedMs} ms）`
          : `不可达：${result.error || '没有回应'}`
      )
    } finally {
      setProbing(false)
    }
  }

  const submit = async () => {
    try {
      await login(url, username, password)
      navigate({ name: 'home' })
    } catch {
      // 错误已经写进 store（登录页那行红字）
    }
  }

  return (
    <div className="flex min-h-full flex-col gap-3 px-6 pb-4 pt-4">
      <PageHeader
        title="连接服务器"
        subtitle={
          status === 'authenticated'
            ? `当前已连接${accounts ? `：${accounts}` : ''}`
            : '连上之后可以浏览服务器曲库、歌单与搜索；不登录也能听本机文件'
        }
        actions={
          <button
            className="btn-soft"
            onClick={() => {
              closeLogin()
              navigate({ name: 'home' })
            }}
          >
            <Icon name="i-back" className="h-3 w-3" />
            返回
          </button>
        }
      />

      <div className="grid max-w-[860px] grid-cols-[minmax(0,1fr)_320px] gap-4">
        <div className="flex flex-col gap-3 rounded-[10px] border border-solid border-line bg-surface p-4">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold text-ink-2">服务器地址</span>
            <div className="flex items-center gap-2">
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="http://localhost:58091"
                className="h-8 min-w-0 flex-1 rounded-md border border-solid border-line bg-surface px-2.5 text-[11px] text-ink outline-none focus:border-accent"
              />
              <button className="btn-soft" disabled={probing} onClick={() => void doProbe()}>
                {probing ? '探测中…' : '探测'}
              </button>
            </div>
            {probeResult ? (
              <span
                className={`probe-result text-[9.5px] ${probeResult.startsWith('可达') ? 'text-[#3F9E80]' : 'text-danger'}`}
              >
                {probeResult}
              </span>
            ) : null}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold text-ink-2">用户名</span>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="login-form h-8 rounded-md border border-solid border-line bg-surface px-2.5 text-[11px] text-ink outline-none focus:border-accent"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold text-ink-2">密码</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit()
              }}
              className="login-form h-8 rounded-md border border-solid border-line bg-surface px-2.5 text-[11px] text-ink outline-none focus:border-accent"
            />
          </label>

          {error ? <div className="text-[10px] text-danger">{error}</div> : null}

          <button className="btn-solid self-start" disabled={busy} onClick={() => void submit()}>
            <Icon name="i-login" className="h-3 w-3" />
            {busy ? '正在登录…' : '登录'}
          </button>
        </div>

        <div className="flex flex-col gap-2 rounded-[10px] border border-solid border-line bg-surface-2 p-3">
          <b className="text-[11px] font-semibold text-ink">这台机器上的服务器</b>
          {servers.length === 0 ? (
            <span className="text-[10px] leading-[1.6] text-ink-3">
              还没有保存过服务器。登录一次之后它会留在这里，下次一点就进。
            </span>
          ) : (
            servers.map((server) => (
              <div
                key={server.url}
                className="source-row flex items-center gap-2 rounded-md border border-solid border-line bg-surface px-2 py-1.5"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[10.5px] font-medium text-ink">{server.name}</span>
                  <span className="truncate text-[9px] text-ink-3">{server.url}</span>
                </div>
                <button className="btn-soft sm" onClick={() => void switchServer(server.url)}>
                  进入
                </button>
                <button
                  className="btn-danger sm"
                  onClick={() => void forgetServer(server.url)}
                  aria-label="忘记这台服务器"
                >
                  移除
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
