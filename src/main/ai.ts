import Anthropic from '@anthropic-ai/sdk'
import type { WebContents } from 'electron'
import type {
  ListModelsRequest,
  ModelInfo,
  AgentStep,
  AiRequest,
  AiStreamEvent,
  AppSettings,
  CommandResult,
  HostMetrics,
  ServerConfig
} from '../shared/types'
import { getDriver, loadStore } from './store'
import { collectMetrics, execCommand } from './ssh'
import { assessCommand } from './policy'
import { checkReadOnlySql } from './sql-guard'

const DIALECT: Record<string, string> = {
  mysql: 'MySQL 8+',
  postgres: 'PostgreSQL 14+',
  sqlite: 'SQLite 3'
}

const activeRequests = new Map<string, AbortController>()

function formatBytes(kb: number): string {
  if (!kb) return '未知'
  const gb = kb / 1024 / 1024
  if (gb >= 1) return `${gb.toFixed(1)} GB`
  const mb = kb / 1024
  return `${mb.toFixed(0)} MB`
}

export function describeMetrics(m: HostMetrics): string {
  const memUsed = m.memTotalKb - m.memAvailableKb
  const memPct = m.memTotalKb ? Math.round((memUsed / m.memTotalKb) * 100) : 0
  const diskPct = m.diskTotalKb ? Math.round((m.diskUsedKb / m.diskTotalKb) * 100) : 0
  const lines = [
    `主机名：${m.hostname || '未知'}`,
    `系统：${m.osName || '未知'}（内核 ${m.kernel || '未知'}）`,
    `运行时长：${m.uptime || '未知'}`,
    `CPU 核心：${m.cpuCount}，负载：${m.loadAvg ? m.loadAvg.join(' / ') : '未知'}`,
    `内存：${formatBytes(memUsed)} / ${formatBytes(m.memTotalKb)}（${memPct}%）`,
    `磁盘 ${m.diskMount}：${formatBytes(m.diskUsedKb)} / ${formatBytes(m.diskTotalKb)}（${diskPct}%）`,
    `进程数：${m.processes}`
  ]
  if (m.topProcesses.length) {
    lines.push(
      `CPU 占用最高的进程：\n${m.topProcesses
        .map((p) => `  - PID ${p.pid}  CPU ${p.cpu}%  MEM ${p.mem}%  ${p.command}`)
        .join('\n')}`
    )
  }
  return lines.join('\n')
}

function systemPrompt(req: AiRequest): string {
  const dialect = DIALECT[req.dbType] ?? req.dbType
  const dbCtx = `数据库：${dialect}，库名「${req.database}」`

  const base = `你是 HStackPie 内置的运维与数据库助手。回答一律使用简体中文。
当前上下文：${dbCtx}。`

  if (req.action === 'server-ops' && req.server) {
    const readonly = !req.allowWriteCommands
    return `${base}

你现在连接着服务器「${req.server.name}」（${req.server.username}@${req.server.host}）。

你可以通过 shell 工具执行命令来排查和操作这台服务器。工作方式：
1. 需要获取信息时，直接调用 shell 工具，不要猜测；
2. 一次只执行必要的命令，优先只读命令（df、free、ps、systemctl status、journalctl、docker ps 等）；
3. 拿到输出后用中文总结给用户，重点说结论和下一步建议；
4. 命令输出可能很长，用 tail/head/grep 裁剪。
${readonly ? '\n注意：当前是【只读模式】，只能执行查看类命令。修改类命令会被拦截，如用户需要修改请提示其先在设置中开启写操作。' : '\n注意：当前允许写操作，但删除、格式化、关机等破坏性命令仍会被强制拦截。执行修改前先说明意图。'}
5. 不要执行交互式命令（vim、top 等长期占用的），用非交互替代（如 ps aux 代替 top）。`
  }

  switch (req.action) {
    case 'explain-schema':
      return `${base}
分析下方表结构 DDL，用 Markdown 输出：
## 业务含义
## 表间关系
## 设计问题`
    case 'explain-result':
      return `${base}
解读用户提供的查询结果：说明数据含义、异常值、空值与重复。要具体引用列名和数值。用 Markdown。`
    case 'optimize-sql':
      return `${base}
分析用户给出的 SQL 并优化，输出：## 问题 ## 优化建议 ## 优化后的 SQL（代码块）`
    case 'chat':
      return `${base}
回答关于这个数据库的问题、编写或修改 SQL。直接给结论。`
    default:
      return `${base}
把用户的自然语言需求转换为 ${dialect} SQL。
规则：
- 只输出一个 \`\`\`sql 代码块，内容可直接执行
- 表名列名必须来自下方表结构；涉及不存在的表先用 -- 注释说明
- 未指定行数时默认加 LIMIT 100`
  }
}

const DB_TOOL_GUIDE = `

你可以用 run_sql 工具在这个数据库上执行只读查询。工作方式：
1. 不确定字段取值、数据格式、枚举值或表间关联时，先查一下真实数据再写，不要猜；
2. 给出最终 SQL 前，先用 run_sql 试跑一次（结果多时加 LIMIT），确认没有语法错误、结果符合预期；试跑报错就修正后再试；
3. 分析慢查询时，可以用 EXPLAIN 查看执行计划；
4. 只做必要的查询，通常 1～4 次就够；
5. 最终回复仍按上面的格式输出，不要把试跑过程整段贴出来。`

function userContent(req: AiRequest, opts: { includeSchema?: boolean } = {}): string {
  const parts: string[] = []
  if (req.action === 'server-ops' && req.server?.metrics) {
    parts.push(`## 服务器当前状态\n${describeMetrics(req.server.metrics)}`)
  }
  if (req.schemaDdl && opts.includeSchema !== false) parts.push(`## 数据库表结构\n\`\`\`sql\n${req.schemaDdl.slice(0, 60000)}\n\`\`\``)
  if (req.currentSql) parts.push(`## 当前 SQL\n\`\`\`sql\n${req.currentSql}\n\`\`\``)
  if (req.resultPreview) parts.push(`## 查询结果预览\n\`\`\`\n${req.resultPreview.slice(0, 20000)}\n\`\`\``)
  parts.push(`## 用户需求\n${req.prompt}`)
  return parts.join('\n\n')
}

const SHELL_TOOL_DESC =
  '在当前连接的服务器上执行一条非交互式 shell 命令，返回标准输出、标准错误与退出码。适用于查看系统状态、日志、进程、磁盘、服务状态等。不要执行交互式命令。'

const SHELL_TOOL: Anthropic.Beta.BetaTool = {
  name: 'shell',
  description: SHELL_TOOL_DESC,
  input_schema: {
    type: 'object',
    properties: {
      command: {
        type: 'string',
        description: '要执行的完整命令，例如 "df -h" 或 "systemctl status nginx --no-pager"'
      },
      purpose: {
        type: 'string',
        description: '一句话说明这条命令要查什么，便于向用户解释'
      }
    },
    required: ['command']
  }
}

const SQL_TOOL: Anthropic.Beta.BetaTool = {
  name: 'run_sql',
  description:
    '在当前数据库上执行一条只读 SQL（SELECT / WITH / EXPLAIN / SHOW / DESCRIBE / PRAGMA），返回列名和最多 50 行结果。' +
    '用它查看真实数据、确认取值和格式、检查执行计划，或在给出最终 SQL 前试跑验证。写操作和多条语句会被拦截。',
  input_schema: {
    type: 'object',
    properties: {
      sql: { type: 'string', description: '一条只读 SQL 语句。探查数据时自己加 LIMIT。' },
      purpose: { type: 'string', description: '一句话说明这条查询要确认什么' }
    },
    required: ['sql']
  }
}

async function runReadOnlySql(params: {
  requestId: string
  sql: string
  connectionId: string
  signal: AbortSignal
  cmdSeq: () => number
  emit: (e: AiStreamEvent) => void
}): Promise<{ output: string; isError: boolean }> {
  const { requestId, sql, connectionId, signal, emit } = params
  const commandId = `${requestId}-q${params.cmdSeq()}`
  const command = sql.trim()
  emit({ requestId, type: 'tool-start', step: { requestId, kind: 'command', command, commandId } })

  const reason = checkReadOnlySql(command)
  if (reason) {
    emit({
      requestId,
      type: 'tool-result',
      step: { requestId, kind: 'command', command, commandId, blocked: true, blockReason: reason }
    })
    return { output: `查询被拦截：${reason}`, isError: true }
  }

  // 单条查询最多 20 秒，取消整个请求时一并中止
  const qc = new AbortController()
  const timer = setTimeout(() => qc.abort(), 20000)
  const onAbort = (): void => qc.abort()
  signal.addEventListener('abort', onAbort)
  let output: string
  let isError = false
  try {
    const driver = await getDriver(connectionId)
    const result = await driver.query(command, qc.signal)
    const set = result.sets[0]
    if (!set) {
      output = '（无结果）'
    } else if (set.error) {
      output = `错误：${set.error}`
      isError = true
    } else {
      const rows = set.rows.slice(0, 50)
      output = [
        `列：${set.columns.join(', ')}`,
        `共 ${set.rowCount} 行${set.rowCount > rows.length ? `，以下为前 ${rows.length} 行` : ''}，耗时 ${set.durationMs} ms`,
        JSON.stringify(rows, null, 1)
      ].join('\n')
    }
  } catch (err) {
    output = qc.signal.aborted && !signal.aborted ? '查询超时（20 秒）' : `错误：${msg(err)}`
    isError = true
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onAbort)
  }

  emit({
    requestId,
    type: 'tool-result',
    step: { requestId, kind: 'command', command, commandId, output, exitCode: isError ? 1 : 0, blocked: false }
  })
  return { output: output.slice(0, 20000), isError }
}

/** 这些模型支持服务端拒答回退（被安全分类器拒绝时自动换模型重试） */
const FALLBACK_MODELS = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5(-1|-2)?)$/

/** 设置里的五档 → OpenAI 的 reasoning_effort（部分服务商只认三级，会自行降级） */
const EFFORT_MAP: Record<AppSettings['aiEffort'], string> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'high',
  max: 'high'
}

/** OpenAI 兼容接口的函数定义 */
const SHELL_FN = {
  type: 'function' as const,
  function: {
    name: 'shell',
    description: SHELL_TOOL_DESC,
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: '要执行的完整命令，例如 "df -h"'
        },
        purpose: {
          type: 'string',
          description: '一句话说明这条命令要查什么'
        }
      },
      required: ['command']
    }
  }
}

/** 向当前服务商请求可用模型列表 */
export async function listModels(req: ListModelsRequest): Promise<ModelInfo[]> {
  const settings = loadStore().settings

  if (req.provider === 'anthropic') {
    const apiKey = req.apiKey?.trim() || settings.anthropicApiKey || process.env.ANTHROPIC_API_KEY
    if (!apiKey) throw new Error('请先填写 Anthropic API Key')
    const client = new Anthropic({ apiKey, timeout: 15000, maxRetries: 1 })
    const out: ModelInfo[] = []
    try {
      for await (const m of client.models.list()) {
        out.push({ id: m.id, name: m.display_name || m.id, createdAt: m.created_at })
      }
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) throw new Error('API Key 无效或已过期')
      if (err instanceof Anthropic.APIConnectionError) throw new Error('无法连接 Anthropic，请检查网络')
      throw err
    }
    // 新模型排在前面
    return out.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  }

  const baseUrl = (req.baseUrl?.trim() || settings.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')
  const apiKey = req.apiKey?.trim() || settings.openaiApiKey
  const res = await fetch(`${baseUrl}/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(15000)
  }).catch((err) => {
    throw new Error(`无法连接 ${baseUrl}：${msg(err)}`)
  })
  if (res.status === 401 || res.status === 403) throw new Error('API Key 无效或没有权限')
  if (!res.ok) throw new Error(`服务商返回 ${res.status}，可能不支持列出模型，请手动填写`)
  const body = (await res.json()) as { data?: Array<{ id?: string; created?: number }>; models?: Array<{ name?: string }> }
  // 兼容 OpenAI 格式（data[].id）和 Ollama 原生格式（models[].name）
  const ids = body.data?.map((m) => m.id) ?? body.models?.map((m) => m.name) ?? []
  return ids
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .sort((a, b) => a.localeCompare(b))
    .map((id) => ({ id, name: id }))
}

export function cancelAi(requestId: string): void {
  activeRequests.get(requestId)?.abort()
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function emptyResult(message: string): CommandResult {
  return { stdout: '', stderr: message, exitCode: null, durationMs: 0, truncated: false }
}

/**
 * 统一的命令执行 + 安全策略 + 事件上报，两种引擎共用。
 */
async function runCommand(params: {
  requestId: string
  command: string
  server: ServerConfig
  allowWrite: boolean
  signal: AbortSignal
  cmdSeq: () => number
  emit: (e: AiStreamEvent) => void
}): Promise<{ output: string; isError: boolean }> {
  const { requestId, command, server, allowWrite, signal, emit } = params
  const commandId = `${requestId}-c${params.cmdSeq()}`
  const verdict = assessCommand(command, { allowWrite })

  emit({
    requestId,
    type: 'tool-start',
    step: { requestId, kind: 'command', command, commandId }
  })

  if (!verdict.allowed) {
    emit({
      requestId,
      type: 'tool-result',
      step: {
        requestId,
        kind: 'command',
        command,
        commandId,
        blocked: true,
        blockReason: verdict.reason
      }
    })
    return { output: `命令被 HStackPie 安全策略拦截：${verdict.reason}`, isError: true }
  }

  let result: CommandResult = emptyResult('')
  try {
    result = await execCommand(server, command, { timeoutMs: 45000, signal })
  } catch (err) {
    result = emptyResult(`执行失败：${msg(err)}`)
  }

  const outputText = [
    result.stdout.trim(),
    result.stderr.trim() ? `[stderr]\n${result.stderr.trim()}` : '',
    `[exit ${result.exitCode}]${result.truncated ? ' [输出已截断]' : ''}`
  ]
    .filter(Boolean)
    .join('\n')

  emit({
    requestId,
    type: 'tool-result',
    step: {
      requestId,
      kind: 'command',
      command,
      commandId,
      output: outputText,
      exitCode: result.exitCode,
      blocked: false
    }
  })

  return { output: outputText.slice(0, 30000), isError: result.exitCode !== 0 && result.exitCode !== null }
}

export async function streamAi(
  req: AiRequest,
  sender: WebContents,
  resolveServer: (id: string) => ServerConfig | undefined
): Promise<void> {
  const settings = loadStore().settings
  const provider = settings.aiProvider ?? 'anthropic'

  const controller = new AbortController()
  activeRequests.set(req.requestId, controller)

  const useTools = req.action === 'server-ops' && Boolean(req.server)
  const server = req.server ? resolveServer(req.server.serverId) : undefined
  if (useTools && !server) {
    activeRequests.delete(req.requestId)
    sender.send('ai:event', {
      requestId: req.requestId,
      type: 'error',
      error: '服务器配置已不存在'
    })
    return
  }

  const emit = (event: AiStreamEvent): void => {
    if (!sender.isDestroyed()) sender.send('ai:event', event)
  }

  try {
    if (provider === 'openai') {
      await streamOpenAi({ req, settings, sender, emit, controller, useTools, server })
    } else {
      await streamAnthropic({ req, settings, sender, emit, controller, useTools, server })
    }
  } finally {
    activeRequests.delete(req.requestId)
  }
}

async function streamAnthropic(p: {
  req: AiRequest
  settings: AppSettings
  sender: WebContents
  emit: (e: AiStreamEvent) => void
  controller: AbortController
  useTools: boolean
  server: ServerConfig | undefined
}): Promise<void> {
  const { req, settings, emit, controller, useTools, server } = p
  let client: Anthropic
  try {
    const apiKey = settings.anthropicApiKey || process.env.ANTHROPIC_API_KEY
    if (!apiKey) throw new Error('未配置 Anthropic API Key，请在设置中填写')
    client = new Anthropic({ apiKey })
  } catch (err) {
    emit({ requestId: req.requestId, type: 'error', error: msg(err) })
    return
  }

  const allowWrite = Boolean(req.allowWriteCommands)
  let cmdSeason = 0
  const cmdSeq = (): number => (cmdSeason += 1)

  // 数据库模式下给模型只读 SQL 工具，让它查真实数据、试跑自己写的 SQL
  const dbTools = !useTools && Boolean(req.connectionId)
  const tools = useTools ? [SHELL_TOOL] : dbTools ? [SQL_TOOL] : []
  const model = settings.aiModel || 'claude-opus-5-5'

  // 系统提示 + 表结构放在最前面并打缓存标记：同一个库的后续提问可以直接命中缓存
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: 'text', text: systemPrompt(req) + (dbTools ? DB_TOOL_GUIDE : '') }
  ]
  if (req.schemaDdl) {
    system.push({
      type: 'text',
      text: `## 数据库表结构\n\`\`\`sql\n${req.schemaDdl.slice(0, 60000)}\n\`\`\``,
      cache_control: { type: 'ephemeral' }
    })
  }

  try {
    const messages: Anthropic.Beta.BetaMessageParam[] = [
      ...(req.history ?? []).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: userContent(req, { includeSchema: false }) }
    ]
    let inputTokens = 0
    let outputTokens = 0

    for (let round = 0; round < 12; round += 1) {
      if (controller.signal.aborted) throw new Error('已取消')

      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: 32000,
          system,
          // 自适应思考，并返回推理摘要给界面展示
          thinking: { type: 'adaptive', display: 'summarized' },
          output_config: { effort: req.effort || settings.aiEffort || 'medium' },
          // 自动把最新一轮也缓存起来，工具循环的后续轮次更快更省
          cache_control: { type: 'ephemeral' },
          ...(FALLBACK_MODELS.test(model)
            ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
            : {}),
          ...(tools.length ? { tools } : {}),
          messages
        },
        { signal: controller.signal }
      )

      stream.on('thinking', (delta) => emit({ requestId: req.requestId, type: 'thinking', text: delta }))
      stream.on('text', (text) => emit({ requestId: req.requestId, type: 'text', text }))
      const final = await stream.finalMessage()
      inputTokens +=
        final.usage.input_tokens +
        (final.usage.cache_read_input_tokens ?? 0) +
        (final.usage.cache_creation_input_tokens ?? 0)
      outputTokens += final.usage.output_tokens

      if (final.stop_reason === 'refusal') {
        emit({
          requestId: req.requestId,
          type: 'error',
          error: `模型拒绝了该请求（类别：${final.stop_details?.category ?? '未知'}）`
        })
        return
      }

      if (!tools.length || final.stop_reason !== 'tool_use') {
        emit({ requestId: req.requestId, type: 'done', usage: { inputTokens, outputTokens } })
        return
      }

      // 原样回传完整内容（含思考块），保证多轮推理连续
      messages.push({ role: 'assistant', content: final.content })

      const toolResults: Anthropic.Beta.BetaToolResultBlockParam[] = []
      for (const block of final.content) {
        if (block.type !== 'tool_use') continue
        const input = (block.input ?? {}) as { command?: unknown; sql?: unknown }
        const r =
          block.name === 'run_sql' && dbTools
            ? await runReadOnlySql({
                requestId: req.requestId,
                sql: typeof input.sql === 'string' ? input.sql : '',
                connectionId: req.connectionId!,
                signal: controller.signal,
                cmdSeq,
                emit
              })
            : block.name === 'shell' && useTools
              ? await runCommand({
                  requestId: req.requestId,
                  command: typeof input.command === 'string' ? input.command.trim() : '',
                  server: server!,
                  allowWrite,
                  signal: controller.signal,
                  cmdSeq,
                  emit
                })
              : { output: `未知工具：${block.name}`, isError: true }
        toolResults.push({
          type: 'tool_result',
          tool_use_id: block.id,
          content: r.output,
          is_error: r.isError
        })
      }
      messages.push({ role: 'user', content: toolResults })
    }
    emit({ requestId: req.requestId, type: 'error', error: '智能体执行轮次过多，已停止' })
  } catch (err) {
    if (controller.signal.aborted) {
      emit({ requestId: req.requestId, type: 'error', error: '已取消' })
    } else if (err instanceof Anthropic.AuthenticationError) {
      emit({ requestId: req.requestId, type: 'error', error: 'API Key 无效或已过期' })
    } else if (err instanceof Anthropic.RateLimitError) {
      emit({ requestId: req.requestId, type: 'error', error: '请求过于频繁，请稍后重试' })
    } else if (err instanceof Anthropic.APIError) {
      emit({ requestId: req.requestId, type: 'error', error: `Claude API 错误 ${err.status ?? ''}: ${err.message}` })
    } else {
      emit({ requestId: req.requestId, type: 'error', error: msg(err) })
    }
  }
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string }
  }>
  tool_call_id?: string
}

/**
 * OpenAI 兼容接口（/chat/completions），覆盖 OpenAI、DeepSeek、通义、Kimi、
 * Ollama、vLLM 等同协议服务。用原生 fetch 以避免额外依赖。
 */
async function streamOpenAi(p: {
  req: AiRequest
  settings: AppSettings
  sender: WebContents
  emit: (e: AiStreamEvent) => void
  controller: AbortController
  useTools: boolean
  server: ServerConfig | undefined
}): Promise<void> {
  const { req, settings, emit, controller, useTools, server } = p
  const apiKey = settings.openaiApiKey || process.env.OPENAI_API_KEY
  const baseUrl = (settings.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '')
  if (!apiKey && !/localhost|127\.0\.0\.1/.test(baseUrl)) {
    emit({ requestId: req.requestId, type: 'error', error: '未配置 OpenAI 兼容接口的 API Key，请在设置中填写' })
    return
  }

  const allowWrite = Boolean(req.allowWriteCommands)
  let cmdSeason = 0
  const cmdSeq = (): number => (cmdSeason += 1)

  const messages: OpenAiMessage[] = [
    { role: 'system', content: systemPrompt(req) },
    ...(req.history ?? []).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userContent(req) }
  ]

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`

  try {
    for (let round = 0; round < 12; round += 1) {
      if (controller.signal.aborted) throw new Error('已取消')

      const body: Record<string, unknown> = {
        model: settings.aiModel || 'gpt-4o',
        messages,
        stream: true,
        stream_options: { include_usage: true }
      }
      const effort = req.effort || settings.aiEffort
      // reasoning_effort 只有部分模型支持，其余服务商收到未知参数会直接报错
      const supportsEffort =
        /api\.openai\.com/.test(baseUrl) || /^(o[13-9]|gpt-5)/i.test(settings.aiModel || '')
      if (effort && supportsEffort) body.reasoning_effort = EFFORT_MAP[effort]
      if (useTools) {
        body.tools = [SHELL_FN]
        body.tool_choice = 'auto'
      }

      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal
      })

      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new Error(`OpenAI 兼容接口错误 ${res.status}：${text.slice(0, 300) || res.statusText}`)
      }
      if (!res.body) throw new Error('接口未返回流式响应')

      // 解析 SSE
      let assistantText = ''
      const toolCalls = new Map<number, { id: string; name: string; args: string }>()
      let usage: { inputTokens: number; outputTokens: number } | undefined

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const data = trimmed.slice(5).trim()
          if (!data || data === '[DONE]') continue
          let json: any
          try {
            json = JSON.parse(data)
          } catch {
            continue
          }
          if (json.usage) {
            usage = {
              inputTokens: json.usage.prompt_tokens ?? 0,
              outputTokens: json.usage.completion_tokens ?? 0
            }
          }
          const delta = json.choices?.[0]?.delta
          if (!delta) continue
          if (typeof delta.content === 'string' && delta.content) {
            assistantText += delta.content
            emit({ requestId: req.requestId, type: 'text', text: delta.content })
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = typeof tc.index === 'number' ? tc.index : 0
              const cur = toolCalls.get(idx) ?? { id: '', name: '', args: '' }
              if (tc.id) cur.id = tc.id
              if (tc.function?.name) cur.name += tc.function.name
              if (tc.function?.arguments) cur.args += tc.function.arguments
              toolCalls.set(idx, cur)
            }
          }
        }
      }

      if (toolCalls.size === 0) {
        emit({ requestId: req.requestId, type: 'done', usage })
        return
      }

      const calls = [...toolCalls.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, v]) => v)
        .map((c, i) => ({ ...c, id: c.id || `call_${round}_${i}` }))

      messages.push({
        role: 'assistant',
        content: assistantText || null,
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: 'function' as const,
          function: { name: c.name, arguments: c.args || '{}' }
        }))
      })

      for (const call of calls) {
        let command = ''
        try {
          const parsed = JSON.parse(call.args || '{}')
          command = String(parsed.command ?? '').trim()
        } catch {
          command = ''
        }
        const callId = call.id
        if (!command) {
          messages.push({ role: 'tool', content: '工具调用参数缺少 command 字段', tool_call_id: callId })
          continue
        }
        const r = await runCommand({
          requestId: req.requestId,
          command,
          server: server!,
          allowWrite,
          signal: controller.signal,
          cmdSeq,
          emit
        })
        messages.push({ role: 'tool', content: r.output, tool_call_id: callId })
      }
    }
    emit({ requestId: req.requestId, type: 'error', error: '智能体执行轮次过多，已停止' })
  } catch (err) {
    if (controller.signal.aborted) {
      emit({ requestId: req.requestId, type: 'error', error: '已取消' })
    } else {
      emit({ requestId: req.requestId, type: 'error', error: msg(err) })
    }
  }
}

/** 供 UI 直接获取服务器快照 */
export async function snapshotMetrics(server: ServerConfig): Promise<HostMetrics> {
  return collectMetrics(server)
}
