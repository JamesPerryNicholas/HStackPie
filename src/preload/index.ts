import { contextBridge, ipcRenderer } from 'electron'
import type {
  AiRequest,
  AiStreamEvent,
  AppSettings,
  ListModelsRequest,
  ModelInfo,
  CommandResult,
  DatabaseConnectionConfig,
  HostMetrics,
  IpcResult,
  QueryHistoryEntry,
  QueryResult,
  SchemaTable,
  ServerConfig,
  ServerStatus,
  TableColumn,
  TableDataRequest,
  TableDataResult,
  TestConnectionResult,
  UpdateStatus
} from '../shared/types'

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const res = (await ipcRenderer.invoke(channel, ...args)) as IpcResult<T>
  if (!res.ok) throw new Error(res.error)
  return res.data
}

const api = {
  servers: {
    list: (): Promise<ServerConfig[]> => invoke('servers:list'),
    save: (server: ServerConfig): Promise<boolean> => invoke('servers:save', server),
    remove: (id: string): Promise<boolean> => invoke('servers:remove', id),
    test: (server: ServerConfig): Promise<void> => invoke('servers:test', server)
  },
  connections: {
    list: (): Promise<DatabaseConnectionConfig[]> => invoke('connections:list'),
    save: (conn: DatabaseConnectionConfig): Promise<boolean> => invoke('connections:save', conn),
    remove: (id: string): Promise<boolean> => invoke('connections:remove', id),
    close: (id: string): Promise<void> => invoke('connections:close', id),
    test: (id: string): Promise<TestConnectionResult> => invoke('connections:test', id),
    testDraft: (
      conn: DatabaseConnectionConfig,
      server?: ServerConfig
    ): Promise<TestConnectionResult> => invoke('connections:test-draft', conn, server)
  },
  server: {
    exec: (serverId: string, command: string): Promise<CommandResult> =>
      invoke('server:exec', serverId, command),
    metrics: (serverId: string): Promise<HostMetrics> => invoke('server:metrics', serverId),
    connect: (serverId: string): Promise<{ ok: boolean; latencyMs: number }> =>
      invoke('server:connect', serverId),
    disconnect: (serverId: string): Promise<boolean> => invoke('server:disconnect', serverId),
    isConnected: (serverId: string): Promise<boolean> =>
      invoke('server:is-connected', serverId),
    statusAll: (): Promise<ServerStatus[]> => invoke('server:status-all')
  },
  // 自动更新
  update: {
    status: (): Promise<UpdateStatus> => invoke('update:status'),
    check: (): Promise<UpdateStatus> => invoke('update:check'),
    install: (): Promise<boolean> => invoke('update:install'),
    onStatus: (cb: (s: UpdateStatus) => void): (() => void) => {
      const listener = (_e: unknown, s: UpdateStatus): void => cb(s)
      ipcRenderer.on('update:status', listener)
      return () => ipcRenderer.removeListener('update:status', listener)
    }
  },
  // 系统剪贴板（终端右键复制/粘贴用；由主进程读写，最可靠）
  clipboard: {
    readText: (): Promise<string> => invoke('clipboard:read'),
    writeText: (text: string): Promise<boolean> => invoke('clipboard:write', text)
  },
  term: {
    open: (serverId: string, cols: number, rows: number): Promise<string> =>
      invoke('term:open', serverId, cols, rows),
    write: (id: string, data: string): void => ipcRenderer.send('term:write', id, data),
    resize: (id: string, cols: number, rows: number): void =>
      ipcRenderer.send('term:resize', id, cols, rows),
    close: (id: string): void => ipcRenderer.send('term:close', id),
    onData: (cb: (id: string, data: string) => void): (() => void) => {
      const listener = (_e: unknown, id: string, data: string): void => cb(id, data)
      ipcRenderer.on('term:data', listener)
      return () => ipcRenderer.removeListener('term:data', listener)
    },
    onExit: (cb: (id: string) => void): (() => void) => {
      const listener = (_e: unknown, id: string): void => cb(id)
      ipcRenderer.on('term:exit', listener)
      return () => ipcRenderer.removeListener('term:exit', listener)
    }
  },
  db: {
    query: (queryId: string, connectionId: string, sql: string): Promise<QueryResult> =>
      invoke('db:query', queryId, connectionId, sql),
    cancel: (queryId: string): Promise<boolean> => invoke('db:cancel', queryId),
    tables: (id: string): Promise<SchemaTable[]> => invoke('db:tables', id),
    describe: (id: string, table: string, schema?: string): Promise<TableColumn[]> =>
      invoke('db:describe', id, table, schema),
    schemaDdl: (id: string): Promise<string> => invoke('db:schema-ddl', id),
    tableData: (id: string, req: TableDataRequest): Promise<TableDataResult> =>
      invoke('db:table-data', id, req),
    updateRow: (
      id: string,
      mutation: {
        table: string
        schema?: string
        primaryKey: Record<string, unknown>
        changes: Record<string, unknown>
      }
    ): Promise<number> => invoke('db:update-row', id, mutation)
  },
  history: {
    list: (): Promise<QueryHistoryEntry[]> => invoke('history:list'),
    clear: (): Promise<boolean> => invoke('history:clear')
  },
  settings: {
    get: (): Promise<AppSettings> => invoke('settings:get'),
    update: (settings: Partial<AppSettings>): Promise<AppSettings> =>
      invoke('settings:update', settings)
  },
  ai: {
    run: (req: AiRequest): void => ipcRenderer.send('ai:run', req),
    cancel: (requestId: string): void => ipcRenderer.send('ai:cancel', requestId),
    listModels: (req: ListModelsRequest): Promise<ModelInfo[]> => invoke('ai:list-models', req),
    onEvent: (cb: (event: AiStreamEvent) => void): (() => void) => {
      const listener = (_e: unknown, payload: AiStreamEvent): void => cb(payload)
      ipcRenderer.on('ai:event', listener)
      return () => ipcRenderer.removeListener('ai:event', listener)
    }
  },
  dialog: {
    pickSqliteFile: (): Promise<string | null> => invoke('dialog:pick-sqlite-file'),
    pickSqliteSave: (): Promise<string | null> => invoke('dialog:pick-sqlite-save'),
    pickPrivateKey: (): Promise<string | null> => invoke('dialog:pick-private-key'),
    saveExport: (defaultName: string, content: string): Promise<string | null> =>
      invoke('dialog:save-export', defaultName, content)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type HStackPieApi = typeof api
