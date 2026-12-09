import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Terminal as TermIcon,
  Play,
  Loader2,
  Trash2,
  Copy,
  Check,
  AlertTriangle,
  RefreshCw,
  Cpu,
  HardDrive,
  MemoryStick,
  Activity,
  Clock,
  Server as ServerIcon
} from 'lucide-react'
import { useStore } from '../lib/store'
import { ServerTerminal } from './ServerTerminal'
import { AnimatedNumber } from './Effects'
import type { CommandResult, HostMetrics, ServerConfig } from '../../../shared/types'
import { formatDuration } from './ui'

interface HistoryEntry {
  command: string
  result: CommandResult
}

/** 主机指标自动刷新间隔 */
const METRICS_INTERVAL_MS = 5000

const QUICK_COMMANDS = [
  { label: '系统信息', cmd: 'uname -a && cat /etc/os-release 2>/dev/null | head -4' },
  { label: '磁盘', cmd: 'df -h' },
  { label: '内存', cmd: 'free -h' },
  { label: '负载', cmd: 'uptime && cat /proc/loadavg 2>/dev/null' },
  { label: '进程 Top', cmd: 'ps aux --sort=-%cpu 2>/dev/null | head -12' },
  { label: '监听端口', cmd: 'ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null' },
  { label: '失败服务', cmd: 'systemctl --failed --no-pager 2>/dev/null' },
  { label: '最近日志', cmd: 'journalctl -n 60 --no-pager 2>/dev/null' }
]

/** 空态里展示的常用排查命令，带一句说明 */
const STARTERS = [
  { title: '服务是否在跑', cmd: 'systemctl --failed --no-pager', desc: '列出启动失败的服务' },
  { title: '端口被谁占用', cmd: 'ss -tlnp', desc: '列出本机监听端口和进程' },
  { title: '磁盘空间', cmd: 'df -h', desc: '各挂载点使用率' },
  { title: '最近日志', cmd: 'journalctl -n 60 --no-pager', desc: '最近 60 行系统日志' }
]

export function ServerConsole({ server }: { server: ServerConfig }): React.JSX.Element {
  const showToast = useStore((s) => s.showToast)
  const allowWrite = useStore((s) => Boolean(s.settings?.allowWriteCommands))
  // 命令：一次一条、可拦截；终端：像 Xshell 的实时交互
  const [mode, setMode] = useState<'cmd' | 'term'>('cmd')
  const [termOpened, setTermOpened] = useState(false)
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [command, setCommand] = useState('')
  const [running, setRunning] = useState(false)
  const [metrics, setMetrics] = useState<HostMetrics | null>(null)
  const [metricsAt, setMetricsAt] = useState<Date | null>(null)
  const metricsInflight = useRef(false)
  const [loadingMetrics, setLoadingMetrics] = useState(false)
  const [connected, setConnected] = useState(false)
  const [historyIdx, setHistoryIdx] = useState(-1)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const run = useCallback(
    async (cmd: string) => {
      const trimmed = cmd.trim()
      if (!trimmed || running) return
      setRunning(true)
      setCommand('')
      setHistoryIdx(-1)
      try {
        const result = await window.api.server.exec(server.id, trimmed)
        setEntries((prev) => [...prev, { command: trimmed, result }])
        setConnected(true)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        setEntries((prev) => [
          ...prev,
          {
            command: trimmed,
            result: { stdout: '', stderr: message, exitCode: null, durationMs: 0, truncated: false }
          }
        ])
        setConnected(false)
      } finally {
        setRunning(false)
        requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }))
      }
    },
    [server.id, running]
  )

  // silent：后台自动刷新时不转圈，避免界面闪
  const loadMetrics = useCallback(
    async (silent = false) => {
      if (metricsInflight.current) return
      metricsInflight.current = true
      if (!silent) setLoadingMetrics(true)
      try {
        const m = await window.api.server.metrics(server.id)
        setMetrics(m)
        setMetricsAt(new Date())
        setConnected(true)
      } catch {
        setConnected(false)
      } finally {
        metricsInflight.current = false
        if (!silent) setLoadingMetrics(false)
      }
    },
    [server.id]
  )

  useEffect(() => {
    setEntries([])
    setMetrics(null)
    setMetricsAt(null)
    setMode('cmd')
    setTermOpened(false)
    loadMetrics().catch(() => undefined)
  }, [server.id, loadMetrics])

  // 页面开着、已连上、窗口在前台时，每 5 秒自动刷新一次指标
  useEffect(() => {
    if (!connected) return
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadMetrics(true)
    }, METRICS_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [connected, loadMetrics])

  const scrollHistory = (dir: 1 | -1): void => {
    const cmds = entries.map((e) => e.command)
    if (cmds.length === 0) return
    let next = historyIdx + dir
    if (next < 0) next = 0
    if (next >= cmds.length) {
      setHistoryIdx(-1)
      setCommand('')
      return
    }
    setHistoryIdx(next)
    setCommand(cmds[cmds.length - 1 - next])
  }

  return (
    <div className="server-console">
      <div className="server-console-head">
        <div className="sc-title">
          <span className={`sc-dot ${connected ? 'on' : 'off'}`} />
          <span className="dim" style={{ fontSize: 11.5 }}>
            {connected ? 'SSH 已连接 · 命令直接在该主机执行' : 'SSH 未连接'}
          </span>
        </div>
        <div className="sc-mode seg-nav">
          <button
            className={mode === 'cmd' ? 'on' : ''}
            onClick={() => setMode('cmd')}
            title="一次一条，执行前逐条检查，危险命令会被拦截"
          >
            命令
          </button>
          <button
            className={mode === 'term' ? 'on' : ''}
            onClick={() => {
              if (!allowWrite) {
                showToast('只读模式下不能用交互终端：终端里的命令无法逐条拦截。可在「设置」里允许写操作。', 'info')
                return
              }
              setTermOpened(true)
              setMode('term')
            }}
            title={
              allowWrite
                ? '像 Xshell 一样实时交互：cd、top、vim 都能用，命令不做检查'
                : '只读模式下不可用（终端里的命令无法逐条拦截）'
            }
          >
            终端
          </button>
        </div>
        <span className={`sc-mode-hint is-${mode}`}>
          {mode === 'cmd' ? (
            <>
              <b>安全查看</b> · 逐条检查，危险命令会被拦截
            </>
          ) : (
            <>
              <b>完整操作</b> · 像 Xshell，命令不做检查，请小心
            </>
          )}
        </span>
        <div className="spacer" />
        {connected && metricsAt && (
          <span className="sc-live dim" title="页面打开时每 5 秒自动刷新">
            <span className="sc-live-dot" />
            实时 · {metricsAt.toLocaleTimeString('zh-CN', { hour12: false })}
          </span>
        )}
        <button
          className="btn sm ghost"
          onClick={() => void loadMetrics()}
          disabled={loadingMetrics}
          title="刷新主机指标"
        >
          <RefreshCw size={12} className={loadingMetrics ? 'spin' : ''} />
          刷新指标
        </button>
        <button
          className="icon-btn"
          title="清空输出"
          onClick={() => setEntries([])}
          style={mode === 'term' ? { visibility: 'hidden' } : undefined}
        >
          <Trash2 size={13} />
        </button>
      </div>

      <div className="sc-body">
        <MetricsPanel metrics={metrics} loading={loadingMetrics} />

        <div className="sc-terminal" style={mode === 'cmd' ? undefined : { display: 'none' }}>
          {entries.length > 0 && (
            <div className="sc-quick">
              {QUICK_COMMANDS.map((q) => (
                <button
                  key={q.label}
                  className="chip"
                  onClick={() => void run(q.cmd)}
                  disabled={running}
                >
                  {q.label}
                </button>
              ))}
            </div>
          )}

          <div className="sc-output" onClick={() => inputRef.current?.focus()}>
            {entries.length === 0 && (
              <div className="sc-start">
                <div className="sc-start-head">
                  <TermIcon size={15} color="var(--fg-muted)" />
                  <span>常用排查</span>
                  <span className="dim">点击直接执行</span>
                </div>
                <div className="sc-start-grid">
                  {STARTERS.map((s) => (
                    <button
                      key={s.title}
                      className="sc-start-card"
                      onClick={() => void run(s.cmd)}
                      disabled={running}
                    >
                      <span className="sc-start-title">{s.title}</span>
                      <span className="sc-start-desc">{s.desc}</span>
                      <span className="sc-start-cmd mono">{s.cmd}</span>
                    </button>
                  ))}
                </div>

                {metrics && (
                  <div className="sc-facts">
                    <div className="sc-facts-head">
                      <ServerIcon size={13} />
                      主机摘要
                    </div>
                    <div className="sc-facts-grid">
                      <Fact label="主机名" value={metrics.hostname || '—'} mono />
                      <Fact label="系统" value={metrics.osName || '—'} />
                      <Fact label="内核" value={metrics.kernel || '—'} mono />
                      <Fact label="CPU 核心" value={String(metrics.cpuCount)} />
                      <Fact
                        label="内存"
                        value={`${((metrics.memTotalKb - metrics.memAvailableKb) / 1024 / 1024).toFixed(1)} / ${(metrics.memTotalKb / 1024 / 1024).toFixed(1)} GB`}
                      />
                      <Fact
                        label="交换分区"
                        value={
                          metrics.swapTotalKb
                            ? `${(metrics.swapFreeKb / 1024 / 1024).toFixed(1)} / ${(metrics.swapTotalKb / 1024 / 1024).toFixed(1)} GB`
                            : '未启用'
                        }
                      />
                      <Fact label="进程" value={String(metrics.processes)} />
                      <Fact label="根分区" value={metrics.diskMount || '/'} mono />
                    </div>
                    <div className="sc-facts-uptime dim">{metrics.uptime || '—'}</div>
                  </div>
                )}

                <div className="sc-start-tip dim">
                  也可以在下方输入任意命令；修改类命令在只读模式下会被拦截。
                </div>
              </div>
            )}
            {entries.map((e, i) => (
              <CommandBlock key={i} entry={e} />
            ))}
            {running && (
              <div className="sc-running">
                <Loader2 size={12} className="spin" /> 执行中…
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="sc-input-row">
            <span className="sc-prompt mono">$</span>
            <input
              ref={inputRef}
              className="mono"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="输入命令，Enter 执行（↑↓ 翻历史）"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void run(command)
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  scrollHistory(1)
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  scrollHistory(-1)
                }
              }}
            />
            <button
              className="btn primary sm"
              onClick={() => void run(command)}
              disabled={running || !command.trim()}
            >
              {running ? <Loader2 size={12} className="spin" /> : <Play size={11} fill="currentColor" />}
              执行
            </button>
          </div>
        </div>
        {termOpened && allowWrite && (
          <ServerTerminal key={server.id} serverId={server.id} visible={mode === 'term'} />
        )}
      </div>
    </div>
  )
}

function Fact({
  label,
  value,
  mono
}: {
  label: string
  value: string
  mono?: boolean
}): React.JSX.Element {
  return (
    <div className="sc-fact">
      <span className="sc-fact-label">{label}</span>
      <span className={`sc-fact-value ${mono ? 'mono' : ''}`} title={value}>
        {value}
      </span>
    </div>
  )
}

function CommandBlock({ entry }: { entry: HistoryEntry }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const { command, result } = entry
  const failed = result.exitCode !== 0 && result.exitCode !== null
  const hasOutput = Boolean(result.stdout.trim() || result.stderr.trim())

  return (
    <div className="sc-block">
      <div className="sc-cmd-line">
        <span className="sc-prompt mono">$</span>
        <span className="sc-cmd mono">{command}</span>
        <button
          className="icon-btn xs"
          title="复制输出"
          onClick={async (e) => {
            e.stopPropagation()
            await navigator.clipboard.writeText(`${result.stdout}${result.stderr}`)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
        >
          {copied ? <Check size={11} color="var(--ok)" /> : <Copy size={11} />}
        </button>
      </div>
      {hasOutput ? (
        <pre className={`sc-out ${failed ? 'failed' : ''}`}>
          {result.stdout}
          {result.stderr && <span className="sc-stderr">{result.stderr}</span>}
        </pre>
      ) : (
        <div className="sc-empty-out dim">
          （无输出）
        </div>
      )}
      <div className="sc-meta">
        <span className={failed ? 'bad' : 'ok'}>
          exit {result.exitCode ?? '?'}
        </span>
        <span>{formatDuration(result.durationMs)}</span>
        {result.truncated && <span className="bad">输出已截断</span>}
      </div>
    </div>
  )
}

function MetricsPanel({
  metrics,
  loading
}: {
  metrics: HostMetrics | null
  loading: boolean
}): React.JSX.Element {
  if (loading && !metrics) {
    return (
      <aside className="metrics-panel">
        <div className="metrics-loading">
          <Loader2 size={14} className="spin" /> 正在采集主机信息…
        </div>
      </aside>
    )
  }
  if (!metrics) {
    return (
      <aside className="metrics-panel">
        <div className="metrics-loading bad">
          <AlertTriangle size={13} /> 无法获取主机信息，请检查 SSH 连接
        </div>
      </aside>
    )
  }

  const memUsed = metrics.memTotalKb - metrics.memAvailableKb
  const memPct = metrics.memTotalKb ? (memUsed / metrics.memTotalKb) * 100 : 0
  const diskPct = metrics.diskTotalKb ? (metrics.diskUsedKb / metrics.diskTotalKb) * 100 : 0
  const load1 = metrics.loadAvg?.[0] ?? 0
  const loadPct = metrics.cpuCount ? Math.min(100, (load1 / metrics.cpuCount) * 100) : 0

  const gb = (kb: number): string => `${(kb / 1024 / 1024).toFixed(1)} GB`

  return (
    <aside className="metrics-panel">
      <div className="metrics-head">
        <span className="metrics-title">主机概况</span>
        {metrics.hostname && <span className="metrics-host mono">{metrics.hostname}</span>}
      </div>

      <MetricCard
        icon={<Cpu size={12} />}
        label="CPU 负载"
        value={metrics.loadAvg ? metrics.loadAvg[0].toFixed(2) : '—'}
        sub={`${metrics.cpuCount} 核 · ${metrics.loadAvg?.map((n) => n.toFixed(2)).join(' / ') ?? '—'}`}
        pct={loadPct}
        tone={loadPct > 80 ? 'bad' : loadPct > 60 ? 'warn' : 'ok'}
      />
      <MetricCard
        icon={<MemoryStick size={12} />}
        label="内存"
        value={`${memPct.toFixed(0)}%`}
        sub={`${gb(memUsed)} / ${gb(metrics.memTotalKb)}`}
        pct={memPct}
        tone={memPct > 90 ? 'bad' : memPct > 75 ? 'warn' : 'ok'}
      />
      <MetricCard
        icon={<HardDrive size={12} />}
        label={`磁盘 ${metrics.diskMount}`}
        value={`${diskPct.toFixed(0)}%`}
        sub={`${gb(metrics.diskUsedKb)} / ${gb(metrics.diskTotalKb)}`}
        pct={diskPct}
        tone={diskPct > 90 ? 'bad' : diskPct > 75 ? 'warn' : 'ok'}
      />
      <MetricCard
        icon={<Activity size={12} />}
        label="进程数"
        value={<AnimatedNumber value={metrics.processes} />}
        sub="运行中进程"
        pct={null}
        tone="ok"
      />

      <div className="metrics-meta">
        <div>
          <Clock size={11} /> {metrics.uptime || '—'}
        </div>
        <div className="dim">{metrics.osName || '—'}</div>
        <div className="dim mono">kernel {metrics.kernel || '—'}</div>
      </div>

      {metrics.mounts.length > 0 && (
        <div className="metrics-block">
          <div className="metrics-block-title">磁盘挂载</div>
          {metrics.mounts.map((m) => (
            <div key={`${m.filesystem}${m.mount}`} className="mount-row" title={m.filesystem}>
              <span className="mount-name mono">{m.mount}</span>
              <div className="mount-bar">
                <div
                  className={`mount-fill ${m.pct > 90 ? 'bad' : m.pct > 75 ? 'warn' : 'ok'}`}
                  style={{ width: `${Math.min(100, m.pct)}%` }}
                />
              </div>
              <span className="mount-pct">{m.pct}%</span>
            </div>
          ))}
        </div>
      )}

      {metrics.topProcesses.length > 0 && (
        <div className="metrics-block metrics-procs">
          <div className="metrics-block-title">CPU 占用最高</div>
          {metrics.topProcesses.map((p) => (
            <div key={p.pid} className="proc-row mono" title={`PID ${p.pid}`}>
              <span className="proc-name">{p.command}</span>
              <span className="proc-cpu">{p.cpu}%</span>
              <span className="proc-mem">{p.mem}%</span>
            </div>
          ))}
        </div>
      )}
    </aside>
  )
}

function MetricCard({
  icon,
  label,
  value,
  sub,
  pct,
  tone
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
  sub: string
  pct: number | null
  tone: 'ok' | 'warn' | 'bad'
}): React.JSX.Element {
  return (
    <div className="metric-card">
      <div className="metric-label">
        {icon}
        {label}
      </div>
      <div className={`metric-value ${tone}`}>{value}</div>
      {pct !== null ? (
        <div className="metric-bar">
          <div className={`metric-fill ${tone}`} style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      ) : (
        <div className="metric-bar" />
      )}
      <div className="metric-sub">{sub}</div>
    </div>
  )
}
