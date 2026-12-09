export type DbType = 'mysql' | 'postgres' | 'sqlite'

export type ServerAuthType = 'password' | 'privateKey'

export interface ServerConfig {
  id: string
  name: string
  host: string
  port: number
  username: string
  authType: ServerAuthType
  password?: string
  privateKey?: string
  passphrase?: string
  /** 显示用标签，如 "生产" */
  group?: string
  color?: string
  createdAt: number
}

export interface CommandResult {
  stdout: string
  stderr: string
  exitCode: number | null
  durationMs: number
  truncated: boolean
}

export interface HostMetrics {
  uptime: string
  loadAvg: [number, number, number] | null
  cpuCount: number
  memTotalKb: number
  memAvailableKb: number
  swapTotalKb: number
  swapFreeKb: number
  diskTotalKb: number
  diskUsedKb: number
  diskMount: string
  osName: string
  kernel: string
  hostname: string
  processes: number
  topProcesses: Array<{ pid: string; cpu: string; mem: string; command: string }>
  mounts: Array<{
    filesystem: string
    mount: string
    totalKb: number
    usedKb: number
    pct: number
  }>
  collectedAt: number
}

export interface ServerStatus {
  serverId: string
  online: boolean
  message?: string
  latencyMs?: number
}


export interface DatabaseConnectionConfig {
  id: string
  name: string
  type: DbType
  /** 绑定到某台服务器的连接（通过 SSH 隧道），为空表示直连 */
  serverId?: string
  host: string
  port: number
  username: string
  password?: string
  database: string
  charset?: string
  ssl?: boolean
  /** 连接颜色标记 */
  color?: string
  createdAt: number
}

export interface TestConnectionResult {
  ok: boolean
  message: string
  serverVersion?: string
  latencyMs?: number
}

export interface ResultSet {
  columns: string[]
  rows: Array<Record<string, unknown>>
  rowCount: number
  affectedRows?: number
  statementType: string
  sql: string
  message?: string
  error?: string
  durationMs: number
}

export interface QueryResult {
  sets: ResultSet[]
  durationMs: number
  /** 总耗时等附加信息 */
  notices?: string[]
}

export interface SchemaTable {
  name: string
  schema?: string
  type: 'table' | 'view'
  rowEstimate?: number
}

export interface TableColumn {
  name: string
  dataType: string
  nullable: boolean
  defaultValue?: string | null
  isPrimaryKey: boolean
  comment?: string | null
  /** 是否自增/序列 */
  autoIncrement?: boolean
}

export interface TableDataRequest {
  table: string
  schema?: string
  limit: number
  offset: number
  orderBy?: string
  orderDir?: 'asc' | 'desc'
  filter?: string
}

export interface TableDataResult {
  columns: SchemaTableColumnInfo[]
  rows: Array<Record<string, unknown>>
  total: number
  primaryKeys: string[]
  durationMs: number
}

export interface SchemaTableColumnInfo {
  name: string
  dataType: string
  nullable: boolean
}

export interface RowMutation {
  table: string
  schema?: string
  primaryKey: Record<string, unknown>
  changes: Record<string, unknown>
}

export type AiAction =
  | 'generate-sql'
  | 'explain-schema'
  | 'explain-result'
  | 'optimize-sql'
  | 'chat'
  | 'server-ops'

export interface AiServerContext {
  serverId: string
  name: string
  host: string
  username: string
  metrics?: HostMetrics
}

export interface AiRequest {
  requestId: string
  action: AiAction
  prompt: string
  dbType: DbType
  database: string
  schemaDdl?: string
  currentSql?: string
  resultPreview?: string
  history?: Array<{ role: 'user' | 'assistant'; content: string }>
  /** 开启后允许模型实际执行服务器命令 */
  server?: AiServerContext
  /** 允许执行写操作（否则只读） */
  allowWriteCommands?: boolean
  /** 当前数据库连接：提供后智能体可执行只读 SQL 自行验证 */
  connectionId?: string
  /** 本次对话选择的推理强度，未提供时用上次的选择 */
  effort?: AppSettings['aiEffort']
}

export type AgentStepKind = 'command' | 'answer'

export interface AgentStep {
  requestId: string
  kind: AgentStepKind
  /** kind=command */
  command?: string
  commandId?: string
  output?: string
  exitCode?: number | null
  blocked?: boolean
  blockReason?: string
  /** kind=answer */
  text?: string
}

export interface AiStreamEvent {
  requestId: string
  /** thinking：模型推理过程的摘要（流式增量） */
  type: 'text' | 'thinking' | 'done' | 'error' | 'tool-start' | 'tool-result'
  text?: string
  error?: string
  usage?: { inputTokens: number; outputTokens: number }
  step?: AgentStep
}

export type AiProvider = 'anthropic' | 'openai'

/** 从服务商在线拉取的可用模型 */
export interface ModelInfo {
  id: string
  /** 显示名，没有时与 id 相同 */
  name: string
  createdAt?: string
}

/** 拉取模型列表：用设置弹窗里正在填写的值，未填则用已保存的 */
export interface ListModelsRequest {
  provider: AiProvider
  apiKey?: string
  baseUrl?: string
}

export interface AppSettings {
  /** 模型供应商：Anthropic 原生，或 OpenAI 兼容接口 */
  aiProvider?: AiProvider
  anthropicApiKey?: string
  /** OpenAI 兼容接口的密钥 */
  openaiApiKey?: string
  /** 自定义接口地址，留空用 https://api.openai.com/v1 */
  openaiBaseUrl?: string
  aiModel: string
  aiEffort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  fontSize: number
  /** 允许智能体在服务器上执行修改类命令 */
  allowWriteCommands?: boolean
}

export interface QueryHistoryEntry {
  id: string
  connectionId: string
  sql: string
  success: boolean
  durationMs: number
  rowCount: number
  at: number
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }

export type UpdateState =
  | 'idle'
  | 'disabled'
  | 'checking'
  | 'none'
  | 'downloading'
  | 'ready'
  | 'error'

export interface UpdateStatus {
  state: UpdateState
  /** 当前运行的版本 */
  current: string
  /** 发现 / 已下载的新版本 */
  version?: string
  percent?: number
  message?: string
  checkedAt?: number
}
