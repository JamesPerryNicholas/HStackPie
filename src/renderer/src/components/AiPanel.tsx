import React, { useEffect, useRef, useState } from 'react'
import {
  Sparkles,
  Send,
  Wand2,
  FileCode2,
  ListChecks,
  Gauge,
  Trash2,
  X,
  Square,
  AlertTriangle,
  Copy,
  CornerDownLeft,
  Terminal,
  CheckCircle2,
  XCircle,
  Ban,
  ChevronDown,
  ChevronRight,
  Loader2,
  ShieldAlert
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { activeQueryTab, dbTypeOf, useStore } from '../lib/store'
import { BorderBeam, ThinkingDots } from './Effects'
import { EFFORT_LEVELS, GalaxyEffortSlider } from './GalaxyEffortSlider'
import type { AiAction, AiStreamEvent, AgentStep, AppSettings } from '../../../shared/types'

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** 模型推理过程摘要 */
  thinking?: string
  streaming?: boolean
  error?: string
  usage?: { inputTokens: number; outputTokens: number }
}

type Effort = AppSettings['aiEffort']

/** 滑块六档 → 请求的五档；Galaxy 与 Max 同为最高档 */
const EFFORT_FROM_SLIDER: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max', 'max']
const SLIDER_FROM_EFFORT: Record<Effort, number> = { low: 0, medium: 1, high: 2, xhigh: 3, max: 4 }

let msgSeq = 1
const uid = (): string => `m${msgSeq++}-${Date.now().toString(36)}`

const DB_ACTIONS: Array<{ action: AiAction; label: string; icon: React.ReactNode; hint: string }> = [
  {
    action: 'generate-sql',
    label: '生成 SQL',
    icon: <Wand2 size={11} />,
    hint: '用中文描述你想查什么，下面几个可以点'
  },
  {
    action: 'optimize-sql',
    label: '优化 SQL',
    icon: <Gauge size={11} />,
    hint: '分析编辑器里的 SQL 并给出优化版本'
  },
  {
    action: 'explain-schema',
    label: '解读表结构',
    icon: <FileCode2 size={11} />,
    hint: '分析当前数据库表设计、表间关系与潜在问题'
  },
  {
    action: 'explain-result',
    label: '分析结果',
    icon: <ListChecks size={11} />,
    hint: '解读最近一次查询结果的数据含义与异常'
  }
]

const SERVER_ACTION = {
  action: 'server-ops' as AiAction,
  label: '服务器运维',
  icon: <Terminal size={11} />,
  hint: '让智能体在这台服务器上执行命令排查问题，下面几个可以点'
}

/** 空态里的示例问题，点击直接发送 */
const DB_EXAMPLES: Record<string, string[]> = {
  'generate-sql': [
    '查出过去 30 天每个用户的订单总额，按金额倒序',
    '统计每个城市有多少用户，并显示占比',
    '找出库存低于 20 的商品，按库存升序'
  ],
  'optimize-sql': [
    '检查当前 SQL 是否有全表扫描风险',
    '给出现在 SQL 的索引建议'
  ],
  'explain-schema': ['解读当前数据库的表结构和表间关系'],
  'explain-result': ['分析最近一次查询结果里有没有异常值']
}

const SERVER_EXAMPLES = [
  '磁盘快满了，看看是什么占了空间',
  '最近有没有服务启动失败',
  '哪个进程占 CPU 最高，该怎么处理'
]

export function AiPanel(): React.JSX.Element {
  const {
    activeConnectionId,
    connections,
    settings,
    setAiOpen,
    newQuery,
    showToast,
    updateSettings
  } = useStore()
  const tab = useStore(activeQueryTab)
  const activeServerId = useStore((s) => s.activeServerId)
  const servers = useStore((s) => s.servers)
  const centerView = useStore((s) => s.centerView)

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [steps, setSteps] = useState<AgentStep[]>([])
  const [input, setInput] = useState('')
  const [action, setAction] = useState<AiAction>('generate-sql')
  const [busy, setBusy] = useState(false)
  // 推理强度在对话里随时调整；记住上次选择，下次打开沿用
  const [effort, setEffort] = useState<Effort>(settings?.aiEffort ?? 'medium')
  useEffect(() => {
    if (settings?.aiEffort) setEffort(settings.aiEffort)
  }, [settings?.aiEffort])
  const pickEffort = (e: Effort): void => {
    setEffort(e)
    void updateSettings({ aiEffort: e })
  }
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const streamedRef = useRef('')
  const thinkingRef = useRef('')

  const conn = connections.find((c) => c.id === activeConnectionId)
  const server = servers.find((s) => s.id === activeServerId)
  const dbType = dbTypeOf(connections, activeConnectionId)
  // 按当前供应商判断是否已配置：OpenAI 兼容接口（如本地 Ollama）可以不填 Key，有地址即可
  const provider = settings?.aiProvider ?? 'anthropic'
  const hasKey =
    !settings ||
    (provider === 'openai'
      ? Boolean(settings.openaiApiKey || settings.openaiBaseUrl)
      : Boolean(settings.anthropicApiKey))
  const allowWrite = Boolean(settings?.allowWriteCommands)

  const isServerMode = action === 'server-ops'

  // 进入服务器视图时自动切到运维模式
  useEffect(() => {
    if (centerView === 'server' && server) setAction('server-ops')
  }, [centerView, server])

  useEffect(() => {
    const off = window.api.ai.onEvent((ev: AiStreamEvent) => {
      if (ev.requestId !== activeRequestId) return
      if (ev.type === 'text' && ev.text) {
        streamedRef.current += ev.text
        setMessages((prev) =>
          prev.map((m) => (m.id === 'streaming' ? { ...m, content: streamedRef.current } : m))
        )
      } else if (ev.type === 'thinking' && ev.text) {
        thinkingRef.current += ev.text
        setMessages((prev) =>
          prev.map((m) => (m.id === 'streaming' ? { ...m, thinking: thinkingRef.current } : m))
        )
      } else if (ev.type === 'tool-start' && ev.step) {
        setSteps((prev) => [...prev, ev.step!])
      } else if (ev.type === 'tool-result' && ev.step) {
        setSteps((prev) =>
          prev.map((s) => (s.commandId === ev.step!.commandId ? { ...s, ...ev.step } : s))
        )
      } else if (ev.type === 'done') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === 'streaming' ? { ...m, id: uid(), streaming: false, usage: ev.usage } : m
          )
        )
        setBusy(false)
        setActiveRequestId(null)
      } else if (ev.type === 'error') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === 'streaming' ? { ...m, id: uid(), streaming: false, error: ev.error } : m
          )
        )
        setBusy(false)
        setActiveRequestId(null)
      }
    })
    return off
  }, [activeRequestId])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, steps])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [input])

  const send = async (): Promise<void> => {
    if (busy) return
    if (!isServerMode && !conn) return
    if (isServerMode && !server) return
    const prompt = input.trim()
    if (!prompt && action !== 'explain-schema' && action !== 'explain-result') return

    const placeholder = isServerMode
      ? SERVER_ACTION.label
      : (DB_ACTIONS.find((a) => a.action === action)?.label ?? '')
    setMessages((prev) => [...prev, { id: uid(), role: 'user', content: prompt || placeholder }])
    setInput('')
    setBusy(true)
    setSteps([])
    streamedRef.current = ''
    thinkingRef.current = ''

    const requestId = `req-${Date.now()}`
    setActiveRequestId(requestId)
    setMessages((prev) => [...prev, { id: 'streaming', role: 'assistant', content: '', streaming: true }])

    let schemaDdl = ''
    let resultPreview: string | undefined
    if (!isServerMode && conn) {
      ;[schemaDdl] = await Promise.all([window.api.db.schemaDdl(conn.id).catch(() => '')])
      const rows = tab?.result?.sets[tab.activeSet]?.rows.slice(0, 20)
      if (rows) resultPreview = JSON.stringify(rows, null, 1)
    }

    let metrics
    if (isServerMode && server) {
      metrics = await window.api.server.metrics(server.id).catch(() => undefined)
    }

    window.api.ai.run({
      requestId,
      action,
      prompt:
        prompt ||
        (action === 'explain-schema' ? '请解读这个数据库的表结构' : '请分析下面的查询结果'),
      dbType,
      database: conn?.database ?? '',
      connectionId: isServerMode ? undefined : conn?.id,
      effort,
      schemaDdl,
      currentSql: tab?.sql.trim() || undefined,
      resultPreview,
      history: messages
        .filter((m) => !m.error)
        .map((m) => ({ role: m.role, content: m.content }))
        .slice(-8),
      server:
        isServerMode && server
          ? {
              serverId: server.id,
              name: server.name,
              host: server.host,
              username: server.username,
              metrics
            }
          : undefined,
      allowWriteCommands: allowWrite
    })
  }

  const stop = (): void => {
    if (activeRequestId) window.api.ai.cancel(activeRequestId)
  }

  // 取最后一个 SQL 代码块：智能体可能先说明试跑过程，最终答案在最后
  const extractSql = (text: string): string | null => {
    const all = [...text.matchAll(/```sql\s*\n([\s\S]*?)```/gi)]
    return all.length ? all[all.length - 1][1].trim() : null
  }

  const applySql = (sql: string): void => {
    newQuery(sql, 'AI 生成')
    showToast('已填入新查询窗口', 'ok')
  }

  const actions = isServerMode || centerView === 'server' ? [SERVER_ACTION, ...DB_ACTIONS] : DB_ACTIONS
  const activeHint = actions.find((a) => a.action === action)?.hint ?? ''
  const canSend = isServerMode ? Boolean(server) : Boolean(conn)
  const examples = isServerMode ? SERVER_EXAMPLES : (DB_EXAMPLES[action] ?? [])

  return (
    <aside className={`ai-panel ${busy ? 'is-busy' : ''}`}>
      <BorderBeam active={busy} color="var(--violet)" durationMs={3200} radius={0} />
      <div className="ai-head">
        <div className="ai-title">
          <Sparkles size={14} color="var(--violet)" />
          智能体
          <span className="ai-model">{settings?.aiModel ?? 'claude'}</span>
        </div>
        <div className="ai-head-actions">
          {messages.length > 0 && (
            <button
              className="icon-btn"
              title="清空对话"
              onClick={() => {
                setMessages([])
                setSteps([])
              }}
            >
              <Trash2 size={13} />
            </button>
          )}
          <button className="icon-btn" title="关闭" onClick={() => setAiOpen(false)}>
            <X size={14} />
          </button>
        </div>
      </div>

      {!hasKey && (
        <div className="ai-warn">
          <AlertTriangle size={13} />
          {provider === 'openai'
            ? '请先在「设置」中配置接口地址和 API Key'
            : '请先在「设置」中配置 Anthropic API Key'}
        </div>
      )}

      {isServerMode && (
        <div className={`ai-scope ${allowWrite ? 'write' : 'readonly'}`}>
          <ShieldAlert size={12} />
          {server ? (
            <>
              当前服务器 <strong>{server.name}</strong> ·{' '}
              {allowWrite ? '允许写操作（破坏性命令仍被拦截）' : '只读模式'}
            </>
          ) : (
            '未选择服务器'
          )}
        </div>
      )}

      <div className="ai-quick">
        {actions.map((a) => (
          <button
            key={a.action}
            className={`chip ${action === a.action ? 'active' : ''}`}
            onClick={() => setAction(a.action)}
            title={a.hint}
          >
            {a.icon}
            {a.label}
          </button>
        ))}
      </div>

      <div className="ai-messages">
        {messages.length === 0 && steps.length === 0 && (
          <div className="ai-empty">
            <div className="ai-empty-mark">
              {isServerMode ? <Terminal size={18} color="#fff" /> : <Sparkles size={18} color="#fff" />}
            </div>
            <div className="ai-empty-title">{isServerMode ? '服务器运维' : '数据库助手'}</div>
            <p className="ai-empty-hint">{activeHint}</p>
            {examples.length > 0 && (
              <div className="ai-examples">
                {examples.map((ex) => (
                  <button
                    key={ex}
                    className="ai-example"
                    disabled={!canSend}
                    onClick={() => {
                      setInput(ex)
                      textareaRef.current?.focus()
                    }}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}
            <p className="dim ai-empty-context">
              {isServerMode
                ? server
                  ? `将直接在 ${server.name} 上执行命令`
                  : '请先在左侧选择一台服务器'
                : conn
                  ? `已读取 ${conn.name} 的表结构作为上下文`
                  : '未选择连接'}
            </p>
          </div>
        )}

        {steps.length > 0 && <StepList steps={steps} />}

        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}`}>
            <div className="msg-avatar">
              {m.role === 'assistant' ? (
                <Sparkles size={11} color="#fff" />
              ) : (
                <span style={{ fontSize: 10, fontWeight: 700 }}>你</span>
              )}
            </div>
            <div className="msg-body">
              {m.role === 'user' ? (
                <div className="md">{m.content}</div>
              ) : m.error ? (
                <div style={{ color: '#ff9c99', fontSize: 12.5 }}>⚠️ {m.error}</div>
              ) : (
                <>
                  {m.thinking && (
                    <details className="msg-reasoning" open={m.streaming && !m.content}>
                      <summary>
                        {m.streaming && !m.content ? (
                          <Loader2 size={11} className="spin" />
                        ) : (
                          <ChevronRight size={11} className="msg-reasoning-chev" />
                        )}
                        思考过程
                      </summary>
                      <div className="msg-reasoning-body">{m.thinking}</div>
                    </details>
                  )}
                  <div className="md">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
                    {m.streaming && (
                      <span
                        style={{
                          display: 'inline-block',
                          width: 6,
                          height: 13,
                          background: 'var(--violet)',
                          verticalAlign: -2,
                          animation: 'spin 1s steps(2) infinite'
                        }}
                      />
                    )}
                  </div>
                  {!m.streaming && m.content && extractSql(m.content) && (
                    <div className="sql-actions">
                      <button
                        className="btn sm primary"
                        onClick={() => applySql(extractSql(m.content)!)}
                      >
                        <CornerDownLeft size={12} />
                        填入编辑器
                      </button>
                      <button
                        className="btn sm ghost"
                        onClick={async () => {
                          await navigator.clipboard.writeText(extractSql(m.content)!)
                          showToast('已复制 SQL', 'ok')
                        }}
                      >
                        <Copy size={12} />
                        复制
                      </button>
                    </div>
                  )}
                  {m.streaming && !m.content && !m.thinking && (
                    <div className="msg-thinking">
                      <ThinkingDots label={isServerMode ? '正在排查' : '正在生成'} />
                    </div>
                  )}
                  {m.usage && (
                    <div className="msg-meta">
                      <span>↑{m.usage.inputTokens}</span>
                      <span>↓{m.usage.outputTokens}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="ai-input">
        <div className="ai-input-box">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isServerMode
                ? '描述问题，例如：磁盘快满了，看看是什么占了空间'
                : action === 'generate-sql'
                  ? '描述你想查什么…'
                  : action === 'optimize-sql'
                    ? '补充说明（可留空）'
                    : '可选补充说明'
            }
            rows={1}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <div className="ai-input-foot">
            <span className="muted" style={{ fontSize: 11 }}>
              {isServerMode
                ? server?.name ?? '未选择服务器'
                : conn?.name ?? '未连接'}
            </span>
            <EffortPicker value={effort} onChange={pickEffort} />
            {busy ? (
              <button className="btn sm danger" onClick={stop}>
                <Square size={11} fill="currentColor" />
                停止
              </button>
            ) : (
              <button
                className="btn primary sm"
                disabled={!canSend || !hasKey}
                onClick={() => void send()}
              >
                <Send size={12} />
                发送
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  )
}

function EffortPicker({
  value,
  onChange
}: {
  value: Effort
  onChange: (e: Effort) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  // 记住滑块位置：Galaxy 和 Max 发送的强度相同，但界面上要停在用户选的那一档
  const [pos, setPos] = useState(SLIDER_FROM_EFFORT[value])
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (EFFORT_FROM_SLIDER[pos] !== value) setPos(SLIDER_FROM_EFFORT[value])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  useEffect(() => {
    if (!open) return
    const onDown = (ev: MouseEvent): void => {
      if (!ref.current?.contains(ev.target as Node)) setOpen(false)
    }
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="effort-picker" ref={ref}>
      <button
        className={`effort-trigger ${open ? 'open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        title="Effort: higher thinks harder, but is slower and costs more"
      >
        <Gauge size={12} />
        Effort · {EFFORT_LEVELS[pos]}
      </button>
      {open && (
        <div className="effort-pop">
          <GalaxyEffortSlider
            value={pos}
            onChange={(v) => {
              setPos(v)
              onChange(EFFORT_FROM_SLIDER[v])
            }}
          />
        </div>
      )}
    </div>
  )
}

function StepList({ steps }: { steps: AgentStep[] }): React.JSX.Element {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  return (
    <div className="agent-steps">
      <div className="agent-steps-title">
        <Terminal size={11} /> 执行记录（{steps.length}）
      </div>
      {steps.map((s) => {
        const isOpen = open[s.commandId ?? ''] ?? false
        const running = s.output === undefined && !s.blocked
        return (
          <div key={s.commandId} className={`agent-step ${s.blocked ? 'blocked' : ''}`}>
            <button
              className="agent-step-head"
              onClick={() =>
                setOpen((o) => ({ ...o, [s.commandId ?? '']: !isOpen }))
              }
            >
              {isOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              {running ? (
                <Loader2 size={11} className="spin" />
              ) : s.blocked ? (
                <Ban size={11} color="var(--danger)" />
              ) : s.exitCode === 0 ? (
                <CheckCircle2 size={11} color="var(--ok)" />
              ) : (
                <XCircle size={11} color="var(--danger)" />
              )}
              <code className="agent-cmd">{s.command}</code>
            </button>
            {(isOpen || s.blocked) && (
              <div className="agent-step-body">
                {s.blocked ? (
                  <div className="agent-blocked">
                    <Ban size={11} /> {s.blockReason}
                  </div>
                ) : (
                  <pre className="agent-out">{s.output ?? '执行中…'}</pre>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
