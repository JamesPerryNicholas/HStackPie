import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Loader2,
  Table2,
  EyeOff,
  Eye,
  KeyRound,
  Lock,
  FolderOpen,
  ArrowLeftRight,
  RefreshCw,
  ChevronDown,
  Sparkles,
  Server as ServerIcon,
  Type,
  Info,
  ShieldCheck,
  ExternalLink
} from 'lucide-react'
import type {
  DatabaseConnectionConfig,
  DbType,
  ModelInfo,
  ServerAuthType,
  ServerConfig
} from '../../../shared/types'
import { useStore } from '../lib/store'
import { Modal, DB_COLORS } from './ui'
import { UpdateControl, useUpdateStatus } from './Update'

const uid = (p: string): string => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
const REPO_URL = 'https://github.com/JamesPerryNicholas/HStackPie'
const DEFAULT_PORTS: Record<DbType, number> = { mysql: 3306, postgres: 5432, sqlite: 0 }

export function ConnectionDialog({
  initial,
  onClose
}: {
  initial?: DatabaseConnectionConfig | null
  onClose: () => void
}): React.JSX.Element {
  const { servers, refreshConnections, selectConnection, showToast } = useStore()
  const editing = Boolean(initial)

  const [type, setType] = useState<DbType>(initial?.type ?? 'mysql')
  const [name, setName] = useState(initial?.name ?? '')
  const [host, setHost] = useState(initial?.host ?? '127.0.0.1')
  const [port, setPort] = useState(initial?.port ?? 3306)
  const [username, setUsername] = useState(initial?.username ?? 'root')
  const [password, setPassword] = useState(initial?.password ?? '')
  const [database, setDatabase] = useState(initial?.database ?? '')
  const [serverId, setServerId] = useState(initial?.serverId ?? '')
  const [color, setColor] = useState(initial?.color ?? DB_COLORS[0])
  const [showPwd, setShowPwd] = useState(false)
  const [testing, setTesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const isSqlite = type === 'sqlite'

  const changeType = (t: DbType): void => {
    setType(t)
    setPort(DEFAULT_PORTS[t])
    if (t === 'sqlite') setServerId('')
    setFeedback(null)
  }

  const build = (): DatabaseConnectionConfig => ({
    id: initial?.id ?? uid('conn'),
    name: name.trim() || (isSqlite ? '本地数据库' : database || host),
    type,
    serverId: isSqlite ? undefined : serverId || undefined,
    host,
    port,
    username,
    password,
    database: isSqlite ? database : database,
    charset: 'utf8mb4',
    ssl: false,
    color,
    createdAt: initial?.createdAt ?? Date.now()
  })

  const boundServer = (): ServerConfig | undefined => servers.find((s) => s.id === serverId)

  const doTest = async (): Promise<void> => {
    setTesting(true)
    setFeedback(null)
    try {
      const res = await window.api.connections.testDraft(build(), boundServer())
      setFeedback({
        ok: res.ok,
        text: res.ok ? `连接成功 · ${res.serverVersion ?? ''} · ${res.latencyMs ?? 0} ms` : res.message
      })
    } finally {
      setTesting(false)
    }
  }

  const doSave = async (): Promise<void> => {
    setSaving(true)
    try {
      const conn = build()
      await window.api.connections.save(conn)
      await refreshConnections()
      await selectConnection(conn.id)
      showToast(editing ? '已保存修改' : '连接已创建', 'ok')
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={editing ? '编辑连接' : '新建数据库连接'}
      onClose={onClose}
      width={580}
      footer={
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            取消
          </button>
          <div className="spacer" />
          <button className="btn" onClick={() => void doTest()} disabled={testing}>
            {testing ? <Loader2 size={13} className="spin" /> : <ArrowLeftRight size={13} />}
            测试连接
          </button>
          <button className="btn primary" onClick={() => void doSave()} disabled={saving}>
            {saving ? <Loader2 size={13} className="spin" /> : null}
            {editing ? '保存' : '保存并连接'}
          </button>
        </div>
      }
    >
      {!editing && (
        <div className="db-type-grid">
          {(['mysql', 'postgres', 'sqlite'] as DbType[]).map((t) => (
            <button
              key={t}
              className={`db-type-card ${type === t ? 'active' : ''}`}
              onClick={() => changeType(t)}
            >
              <Table2 size={18} />
              {t === 'mysql' ? 'MySQL' : t === 'postgres' ? 'PostgreSQL' : 'SQLite'}
            </button>
          ))}
        </div>
      )}

      <div className="row">
        <div className="field" style={{ flex: 2 }}>
          <label>连接名称</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：生产订单库"
            autoFocus
          />
        </div>
        <div className="field">
          <label>颜色标记</label>
          <div style={{ display: 'flex', gap: 5, alignItems: 'center', height: 32 }}>
            {DB_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: c,
                  boxShadow: color === c ? `0 0 0 2px var(--bg-overlay), 0 0 0 3.5px ${c}` : 'none'
                }}
                aria-label={c}
              />
            ))}
          </div>
        </div>
      </div>

      {isSqlite ? (
        <div className="field">
          <label>数据库文件</label>
          <div className="row">
            <input
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
              placeholder="/path/to/app.db 或留空自动创建"
              className="mono"
            />
            <button
              className="btn"
              style={{ flex: '0 0 auto' }}
              onClick={async () => {
                const p = await window.api.dialog.pickSqliteFile()
                if (p) setDatabase(p)
              }}
            >
              <FolderOpen size={13} />
              浏览
            </button>
            <button
              className="btn"
              style={{ flex: '0 0 auto' }}
              onClick={async () => {
                const p = await window.api.dialog.pickSqliteSave()
                if (p) setDatabase(p)
              }}
              title="新建数据库文件"
            >
              新建
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="row">
            <div className="field" style={{ flex: 3 }}>
              <label>主机</label>
              <input value={host} onChange={(e) => setHost(e.target.value)} className="mono" />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>端口</label>
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="mono"
              />
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label>用户名</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} />
            </div>
            <div className="field">
              <label>密码</label>
              <div className="pwd-wrap">
                <input
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button className="pwd-eye" onClick={() => setShowPwd(!showPwd)} type="button">
                  {showPwd ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
            </div>
          </div>
          <div className="field">
            <label>数据库名</label>
            <input
              value={database}
              onChange={(e) => setDatabase(e.target.value)}
              placeholder="要连接的库名"
              className="mono"
            />
          </div>
          <div className="field">
            <label>SSH 隧道</label>
            <select value={serverId} onChange={(e) => setServerId(e.target.value)}>
              <option value="">不使用隧道（直连）</option>
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.username}@{s.host}
                </option>
              ))}
            </select>
          </div>
        </>
      )}

      {feedback && (
        <div className={`inline-feedback ${feedback.ok ? 'ok' : 'bad'}`}>{feedback.text}</div>
      )}
    </Modal>
  )
}

export function ServerDialog({
  initial,
  onClose
}: {
  initial?: ServerConfig | null
  onClose: () => void
}): React.JSX.Element {
  const { refreshServers, showToast } = useStore()
  const editing = Boolean(initial)

  const [name, setName] = useState(initial?.name ?? '')
  const [host, setHost] = useState(initial?.host ?? '')
  const [port, setPort] = useState(initial?.port ?? 22)
  const [username, setUsername] = useState(initial?.username ?? 'root')
  const [authType, setAuthType] = useState<ServerAuthType>(initial?.authType ?? 'password')
  const [password, setPassword] = useState(initial?.password ?? '')
  const [privateKey, setPrivateKey] = useState(initial?.privateKey ?? '')
  const [passphrase, setPassphrase] = useState(initial?.passphrase ?? '')
  const [testing, setTesting] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const build = (): ServerConfig => ({
    id: initial?.id ?? `srv-${Date.now().toString(36)}`,
    name: name.trim() || host,
    host: host.trim(),
    port,
    username,
    authType,
    password: authType === 'password' ? password : undefined,
    privateKey: authType === 'privateKey' ? privateKey : undefined,
    passphrase: authType === 'privateKey' ? passphrase : undefined,
    createdAt: initial?.createdAt ?? Date.now()
  })

  const doTest = async (): Promise<void> => {
    setTesting(true)
    setFeedback(null)
    try {
      await window.api.servers.test(build())
      setFeedback({ ok: true, text: 'SSH 连接成功' })
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setTesting(false)
    }
  }

  const doSave = async (): Promise<void> => {
    await window.api.servers.save(build())
    await refreshServers()
    showToast(editing ? '已保存修改' : '服务器已添加', 'ok')
    onClose()
  }

  return (
    <Modal
      title={editing ? '编辑 SSH 服务器' : '新建 SSH 服务器'}
      onClose={onClose}
      width={560}
      footer={
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>
            取消
          </button>
          <div className="spacer" />
          <button className="btn" onClick={() => void doTest()} disabled={testing || !host}>
            {testing ? <Loader2 size={13} className="spin" /> : null}
            测试 SSH
          </button>
          <button className="btn primary" onClick={() => void doSave()} disabled={!host}>
            保存
          </button>
        </div>
      }
    >
      <div className="field">
        <label>名称</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例如：生产跳板机"
          autoFocus
        />
      </div>
      <div className="row">
        <div className="field" style={{ flex: 3 }}>
          <label>主机地址</label>
          <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="1.2.3.4" className="mono" />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>端口</label>
          <input type="number" value={port} onChange={(e) => setPort(Number(e.target.value))} className="mono" />
        </div>
      </div>
      <div className="field">
        <label>用户名</label>
        <input value={username} onChange={(e) => setUsername(e.target.value)} />
      </div>
      <div className="field">
        <label>认证方式</label>
        <div className="seg">
          <button className={authType === 'password' ? 'on' : ''} onClick={() => setAuthType('password')}>
            <Lock size={12} /> 密码
          </button>
          <button
            className={authType === 'privateKey' ? 'on' : ''}
            onClick={() => setAuthType('privateKey')}
          >
            <KeyRound size={12} /> 私钥
          </button>
        </div>
      </div>
      {authType === 'password' ? (
        <div className="field">
          <label>密码</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
      ) : (
        <>
          <div className="field">
            <label>私钥</label>
            <div className="row">
              <textarea
                rows={5}
                className="mono"
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                style={{ fontSize: 11.5 }}
              />
            </div>
            <button
              className="btn sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={async () => {
                const p = await window.api.dialog.pickPrivateKey()
                if (!p) return
                const text = await fetch(`file://${p.replace(/\\/g, '/')}`)
                  .then((r) => r.text())
                  .catch(() => '')
                if (text) setPrivateKey(text)
              }}
            >
              <FolderOpen size={12} /> 从文件读取
            </button>
          </div>
          <div className="field">
            <label>私钥密码（可选）</label>
            <input type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
          </div>
        </>
      )}
      {feedback && <div className={`inline-feedback ${feedback.ok ? 'ok' : 'bad'}`}>{feedback.text}</div>}
    </Modal>
  )
}

const OPENAI_PRESETS: Array<{ label: string; baseUrl: string; model: string }> = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { label: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-plus' },
  { label: '本地 Ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:14b' }
]

/**
 * 可搜索的模型选择器：不用原生 select / datalist，
 * 避免列表刷新时下拉被关掉、以及 datalist 只显示与已填内容匹配的项。
 */
function ModelPicker({
  value,
  onChange,
  options,
  allowCustom = false
}: {
  value: string
  onChange: (id: string) => void
  options: ModelInfo[]
  allowCustom?: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  // 下方空间不够（比如在设置窗口底部）就往上展开，避免被裁掉
  const [dropUp, setDropUp] = useState(false)
  useLayoutEffect(() => {
    if (!open || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    let limit = window.innerHeight
    for (let el = ref.current.parentElement; el; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY
      if (oy === 'auto' || oy === 'scroll' || oy === 'hidden') {
        limit = Math.min(limit, el.getBoundingClientRect().bottom)
        break
      }
    }
    setDropUp(limit - r.bottom < 280 && r.top > limit - r.bottom)
  }, [open])
  const ref = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const q = query.trim().toLowerCase()
  const filtered = q
    ? options.filter((m) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
    : options
  const showCustom = allowCustom && q.length > 0 && !options.some((m) => m.id.toLowerCase() === q)
  const items: Array<{ id: string; name: string; custom?: boolean }> = [
    ...filtered,
    ...(showCustom ? [{ id: query.trim(), name: query.trim(), custom: true }] : [])
  ]
  const current = options.find((m) => m.id === value)

  useEffect(() => {
    if (!open) return
    const onDown = (ev: MouseEvent): void => {
      if (!ref.current?.contains(ev.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(Math.max(0, options.findIndex((m) => m.id === value)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('.model-opt.active')?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  const pick = (id: string): void => {
    onChange(id)
    setOpen(false)
  }

  return (
    <div className="model-picker" ref={ref}>
      <button type="button" className={`model-trigger ${open ? 'open' : ''}`} onClick={() => setOpen((o) => !o)}>
        <span className="model-trigger-name">{current?.name ?? (value || '选择模型')}</span>
        {current && current.name !== current.id && <span className="model-trigger-id">{current.id}</span>}
        <ChevronDown size={13} className="model-trigger-chev" />
      </button>
      {open && (
        <div className={`model-menu ${dropUp ? 'up' : ''}`}>
          <input
            autoFocus
            className="model-search"
            value={query}
            placeholder={allowCustom ? '搜索，或直接输入模型名' : '搜索模型'}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((a) => Math.min(a + 1, items.length - 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((a) => Math.max(a - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                const it = items[active]
                if (it) pick(it.id)
              } else if (e.key === 'Escape') {
                e.stopPropagation()
                setOpen(false)
              }
            }}
          />
          <div className="model-list" ref={listRef}>
            {items.length === 0 && <div className="model-empty">没有匹配的模型</div>}
            {items.map((m, i) => (
              <button
                type="button"
                key={`${m.custom ? 'custom:' : ''}${m.id}`}
                className={`model-opt ${i === active ? 'active' : ''} ${m.id === value && !m.custom ? 'on' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(m.id)}
              >
                {m.custom ? (
                  <span className="model-opt-name">使用「{m.id}」</span>
                ) : (
                  <>
                    <span className="model-opt-name">{m.name}</span>
                    {m.name !== m.id && <span className="model-opt-id">{m.id}</span>}
                  </>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function SettingsDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { settings, updateSettings, showToast } = useStore()
  const update = useUpdateStatus()
  const [provider, setProvider] = useState<'anthropic' | 'openai'>(settings?.aiProvider ?? 'anthropic')
  const [apiKey, setApiKey] = useState(settings?.anthropicApiKey ?? '')
  const [openaiKey, setOpenaiKey] = useState(settings?.openaiApiKey ?? '')
  const [baseUrl, setBaseUrl] = useState(settings?.openaiBaseUrl ?? 'https://api.openai.com/v1')
  const [model, setModel] = useState(settings?.aiModel ?? 'claude-opus-5-5')
  const [fontSize, setFontSize] = useState(settings?.fontSize ?? 13)
  const [allowWrite, setAllowWrite] = useState(Boolean(settings?.allowWriteCommands))
  const [tab, setTab] = useState<'ai' | 'server' | 'editor' | 'about'>('ai')

  // 在线拉取可用模型；切换供应商或改了 Key / 地址后重新拉
  const [models, setModels] = useState<ModelInfo[] | null>(null)
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsError, setModelsError] = useState('')
  const fetchSeq = useRef(0)
  const lastFetch = useRef('')
  const loadModels = async (force = true): Promise<void> => {
    const key = provider === 'anthropic' ? apiKey : openaiKey
    const sig = `${provider}|${key}|${baseUrl}`
    if (!force && sig === lastFetch.current) return
    lastFetch.current = sig
    if (provider === 'anthropic' && !key.trim()) {
      setModels(null)
      setModelsError('')
      return
    }
    const seqNo = ++fetchSeq.current
    setModelsLoading(true)
    setModelsError('')
    try {
      const list = await window.api.ai.listModels({ provider, apiKey: key, baseUrl })
      if (seqNo !== fetchSeq.current) return
      setModels(list)
      if (!list.length) setModelsError('服务商没有返回任何模型，请手动填写')
    } catch (err) {
      if (seqNo !== fetchSeq.current) return
      setModels(null)
      setModelsError(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err))
    } finally {
      if (seqNo === fetchSeq.current) setModelsLoading(false)
    }
  }
  useEffect(() => {
    void loadModels()
    // 只在供应商切换时自动拉；Key 和地址改完后在失焦时拉
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider])

  // Anthropic 下拉：在线列表优先，拉不到时用内置的三个
  const anthropicOptions: ModelInfo[] =
    models && models.length
      ? models
      : [
          { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
          { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
          { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' }
        ]
  if (provider === 'anthropic' && !anthropicOptions.some((m) => m.id === model)) {
    anthropicOptions.unshift({ id: model, name: model })
  }

  const modelStatus = (
    <div className="model-status">
      <button
        type="button"
        className="model-refresh"
        onClick={() => void loadModels()}
        disabled={modelsLoading}
        title="从服务商重新获取模型列表"
      >
        <RefreshCw size={11} className={modelsLoading ? 'spin' : ''} />
        {modelsLoading ? '正在获取…' : '刷新列表'}
      </button>
      {modelsError ? (
        <span className="model-status-err">{modelsError}</span>
      ) : models && models.length ? (
        <span className="dim">已在线获取 {models.length} 个模型</span>
      ) : provider === 'anthropic' ? (
        <span className="dim">填写 API Key 后会自动获取可用模型</span>
      ) : null}
    </div>
  )

  const save = async (): Promise<void> => {
    await updateSettings({
      aiProvider: provider,
      anthropicApiKey: apiKey.trim() || undefined,
      openaiApiKey: openaiKey.trim() || undefined,
      openaiBaseUrl: baseUrl.trim() || undefined,
      aiModel: model,
      fontSize,
      allowWriteCommands: allowWrite
    })
    showToast('设置已保存', 'ok')
    onClose()
  }

  const sections = [
    { id: 'ai', label: '智能体', icon: <Sparkles size={14} /> },
    { id: 'server', label: '服务器', icon: <ServerIcon size={14} /> },
    { id: 'editor', label: '编辑器', icon: <Type size={14} /> },
    { id: 'about', label: '关于', icon: <Info size={14} /> }
  ] as const

  return (
    <Modal
      title="设置"
      onClose={onClose}
      width={820}
      className="settings-modal"
      bodyClassName="settings-body"
      footer={
        <div className="modal-actions">
          <span className="dim" style={{ fontSize: 11.5 }}>
            修改后点「保存」生效
          </span>
          <div className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={() => void save()}>
            保存
          </button>
        </div>
      }
    >
      <nav className="settings-nav">
        {sections.map((sec) => (
          <button
            key={sec.id}
            className={`settings-nav-item ${tab === sec.id ? 'on' : ''}`}
            onClick={() => setTab(sec.id)}
          >
            {sec.icon}
            {sec.label}
          </button>
        ))}
      </nav>

      <div className="settings-pane">
        {tab === 'ai' && (
          <>
            <SettingsHeader title="智能体" desc="选择 AI 服务商、填写 Key 和模型。推理强度在智能体面板里随时调。" />
            <div className="set-group">
              <SetRow label="模型供应商" desc="Claude 用 Anthropic；DeepSeek、通义、Kimi、Ollama 等选 OpenAI 兼容">
                <div className="seg">
                  <button
                    className={`seg-btn ${provider === 'anthropic' ? 'on' : ''}`}
                    onClick={() => {
                      setProvider('anthropic')
                      if (!model.startsWith('claude')) setModel('claude-opus-5-5')
                    }}
                  >
                    Anthropic（Claude）
                  </button>
                  <button
                    className={`seg-btn ${provider === 'openai' ? 'on' : ''}`}
                    onClick={() => {
                      setProvider('openai')
                      if (model.startsWith('claude')) setModel('gpt-4o')
                    }}
                  >
                    OpenAI 兼容
                  </button>
                </div>
              </SetRow>

              {provider === 'openai' && (
                <SetRow label="接口地址" desc="点下面的服务商可一键填好" stack>
                  <input
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    onBlur={() => void loadModels(false)}
                    placeholder="https://api.openai.com/v1"
                    className="mono"
                  />
                  <div className="preset-chips">
                    {OPENAI_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        className={`chip ${baseUrl === p.baseUrl ? 'active' : ''}`}
                        onClick={() => {
                          setBaseUrl(p.baseUrl)
                          setModel(p.model)
                          setModels(null)
                        }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </SetRow>
              )}

              <SetRow
                label="API Key"
                desc={provider === 'openai' ? '本地 Ollama 可留空' : '在 Anthropic 控制台创建'}
                stack
              >
                {provider === 'anthropic' ? (
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    onBlur={() => void loadModels(false)}
                    placeholder="sk-ant-..."
                    className="mono"
                  />
                ) : (
                  <input
                    type="password"
                    value={openaiKey}
                    onChange={(e) => setOpenaiKey(e.target.value)}
                    onBlur={() => void loadModels(false)}
                    placeholder="sk-..."
                    className="mono"
                  />
                )}
                <span className="set-note">
                  <ShieldCheck size={12} /> 加密保存在本机，只有当前 Windows 账号能解开
                </span>
              </SetRow>

              <SetRow label="模型" desc="会自动从服务商获取可用列表" stack>
                {provider === 'anthropic' ? (
                  <ModelPicker value={model} onChange={setModel} options={anthropicOptions} />
                ) : (
                  <ModelPicker value={model} onChange={setModel} options={models ?? []} allowCustom />
                )}
                {modelStatus}
              </SetRow>
            </div>
          </>
        )}

        {tab === 'server' && (
          <>
            <SettingsHeader title="服务器" desc="控制智能体和终端能对服务器做什么。" />
            <div className="set-group">
              <SetRow
                label="允许写操作"
                desc={
                  <>
                    关闭（只读）：只能查看，修改类命令会被拦截，「终端」页不可用。
                    <br />
                    开启：智能体可重启服务、装软件、改配置；「终端」页可用。
                    <br />
                    智能体执行的删除、格式化、关机等破坏性命令始终会被拦截；终端里的命令不做检查。
                  </>
                }
              >
                <Switch checked={allowWrite} onChange={setAllowWrite} label="允许写操作" />
              </SetRow>
            </div>
            <div className={`set-callout ${allowWrite ? 'warn' : 'ok'}`}>
              {allowWrite ? '当前：允许写操作，请谨慎使用' : '当前：只读模式，最安全'}
            </div>
          </>
        )}

        {tab === 'editor' && (
          <>
            <SettingsHeader title="编辑器" desc="SQL 编辑器的显示方式。" />
            <div className="set-group">
              <SetRow label="字号" desc="11 – 20px">
                <div className="range-row set-range">
                  <input
                    type="range"
                    min={11}
                    max={20}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value))}
                    aria-label="字号"
                  />
                  <span className="mono set-range-val">{fontSize}px</span>
                </div>
              </SetRow>
              <div className="set-preview mono" style={{ fontSize }}>
                <span className="kw">SELECT</span> id, name <span className="kw">FROM</span> users{' '}
                <span className="kw">WHERE</span> status = <span className="str">&apos;active&apos;</span>;
              </div>
            </div>
          </>
        )}

        {tab === 'about' && (
          <>
            <SettingsHeader title="关于" desc="HStackPie · 多服务器与数据库管理工具" />
            <div className="set-group">
              <SetRow label="版本" desc={`当前 ${update?.current ?? '—'} · 启动时和每 4 小时自动检查`}>
                <UpdateControl status={update} />
              </SetRow>
              <SetRow label="源代码" desc="github.com/JamesPerryNicholas/HStackPie">
                <button className="btn sm" onClick={() => window.open(REPO_URL, '_blank')}>
                  <ExternalLink size={12} /> 在 GitHub 打开
                </button>
              </SetRow>
              <SetRow label="配置位置" desc="连接、服务器和设置都存在这里">
                <span className="mono set-path">%APPDATA%\HStackPie</span>
              </SetRow>
              <SetRow label="密码与 Key" desc="数据库密码、SSH 密码和 API Key">
                <span className="set-badge ok">
                  <ShieldCheck size={12} /> 已加密保存
                </span>
              </SetRow>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

function SettingsHeader({ title, desc }: { title: string; desc: string }): React.JSX.Element {
  return (
    <div className="settings-header">
      <h3>{title}</h3>
      <p>{desc}</p>
    </div>
  )
}

/** 设置里的一行：左边名称和说明，右边控件；stack 时控件放到下面占满宽度 */
function SetRow({
  label,
  desc,
  stack,
  children
}: {
  label: string
  desc?: React.ReactNode
  stack?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={`set-row ${stack ? 'stack' : ''}`}>
      <div className="set-row-text">
        <div className="set-row-label">{label}</div>
        {desc && <div className="set-row-desc">{desc}</div>}
      </div>
      <div className="set-row-control">{children}</div>
    </div>
  )
}

/** 开关（代替复选框） */
function Switch({
  checked,
  onChange,
  label
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  )
}

