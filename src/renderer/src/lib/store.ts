import { create } from 'zustand'
import type {
  AppSettings,
  DatabaseConnectionConfig,
  DbType,
  QueryHistoryEntry,
  QueryResult,
  SchemaTable,
  ServerConfig,
  TableDataResult
} from '../../../shared/types'

const api = window.api

export type CenterView = 'query' | 'data' | 'server'

export interface QueryTab {
  id: string
  title: string
  sql: string
  result: QueryResult | null
  activeSet: number
  running: boolean
  queryId: string | null
  error: string | null
  startedAt: number
}

export interface DataTab {
  id: string
  title: string
  connectionId: string
  table: string
  schema?: string
  data: TableDataResult | null
  limit: number
  offset: number
  orderBy?: string
  orderDir: 'asc' | 'desc'
  filter: string
  loading: boolean
  error: string | null
  dirty: Record<number, Record<string, unknown>>
  /** 只显示这一列（在侧栏点字段时设置），为空显示全部 */
  onlyColumn?: string | null
}

export type EditorTab = QueryTab | DataTab

interface AppState {
  servers: ServerConfig[]
  connections: DatabaseConnectionConfig[]
  settings: AppSettings | null
  history: QueryHistoryEntry[]

  activeConnectionId: string | null
  activeServerId: string | null
  /** 服务器按需连接的在线状态 */
  serverOnline: Record<string, boolean>
  tables: SchemaTable[]
  loadingTables: boolean
  tableError: string | null

  centerView: CenterView
  queryTabs: QueryTab[]
  dataTabs: DataTab[]
  activeQueryTabId: string | null
  activeDataTabId: string | null

  sidebarCollapsed: boolean
  aiOpen: boolean
  historyOpen: boolean
  commandOpen: boolean
  toast: { id: number; kind: 'ok' | 'error' | 'info'; text: string } | null

  init: () => Promise<void>
  refreshServers: () => Promise<void>
  refreshConnections: () => Promise<void>
  selectConnection: (id: string | null) => Promise<void>
  selectServer: (id: string | null) => Promise<void>
  refreshServerStatus: () => Promise<void>
  refreshTables: () => Promise<void>

  newQuery: (sql?: string, title?: string) => void
  closeQueryTab: (id: string) => void
  setActiveQueryTab: (id: string) => void
  updateTabSql: (id: string, sql: string) => void
  setActiveSet: (id: string, index: number) => void
  runQuery: (id: string, overrideSql?: string) => Promise<void>
  cancelQuery: (id: string) => Promise<void>

  /** column：只显示这一列；不传则显示全部列 */
  openTable: (table: string, schema?: string, column?: string | null) => Promise<void>
  setOnlyColumn: (tabId: string, column: string | null) => void
  closeDataTab: (id: string) => void
  setActiveDataTab: (id: string) => void
  loadTableData: (id: string, patch?: Partial<DataTab>) => Promise<void>
  editCell: (tabId: string, rowIndex: number, column: string, value: unknown) => void
  commitEdits: (tabId: string) => Promise<void>

  toggleSidebar: () => void
  setAiOpen: (open: boolean) => void
  setHistoryOpen: (open: boolean) => void
  setCommandOpen: (open: boolean) => void
  showToast: (text: string, kind?: 'ok' | 'error' | 'info') => void
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  refreshHistory: () => Promise<void>
  clearHistory: () => Promise<void>
}

let seq = 1
const uid = (p: string): string => `${p}-${Date.now().toString(36)}-${seq++}`

const freshQuery = (title: string, sql = ''): QueryTab => ({
  id: uid('q'),
  title,
  sql,
  result: null,
  activeSet: 0,
  running: false,
  queryId: null,
  error: null,
  startedAt: 0
})

export const useStore = create<AppState>((set, get) => ({
  servers: [],
  connections: [],
  settings: null,
  history: [],
  activeConnectionId: null,
  activeServerId: null,
  serverOnline: {},
  tables: [],
  loadingTables: false,
  tableError: null,
  centerView: 'query',
  queryTabs: [freshQuery('查询 1')],
  dataTabs: [],
  activeQueryTabId: null,
  activeDataTabId: null,
  sidebarCollapsed: false,
  aiOpen: false,
  historyOpen: false,
  commandOpen: false,
  toast: null,

  init: async () => {
    const [servers, connections, settings, history] = await Promise.all([
      api.servers.list(),
      api.connections.list(),
      api.settings.get(),
      api.history.list()
    ])
    set((s) => ({
      servers,
      connections,
      settings,
      history,
      activeQueryTabId: s.activeQueryTabId ?? s.queryTabs[0]?.id ?? null
    }))
    get().refreshServerStatus().catch(() => undefined)
    const first = connections[0]
    if (first) await get().selectConnection(first.id)
  },

  refreshServers: async () => set({ servers: await api.servers.list() }),
  refreshConnections: async () => set({ connections: await api.connections.list() }),

  selectConnection: async (id) => {
    set({ activeConnectionId: id, tables: [], tableError: null, centerView: 'query' })
    if (!id) return
    await get().refreshTables()
  },

  selectServer: async (id) => {
    if (!id) {
      set({ activeServerId: null, centerView: 'query' })
      return
    }
    // 先切视图，SSH 握手在后台完成，避免点击后卡顿
    set({ activeServerId: id, centerView: 'server' })
    try {
      await window.api.server.connect(id)
      set((s) => ({ serverOnline: { ...s.serverOnline, [id]: true } }))
    } catch (err) {
      set((s) => ({ serverOnline: { ...s.serverOnline, [id]: false } }))
      get().showToast(err instanceof Error ? err.message : String(err), 'error')
    }
  },

  refreshServerStatus: async () => {
    try {
      const list = await window.api.server.statusAll()
      // statusAll 只反映已有会话，false 表示"未连接"而非"连接失败"，
      // 所以只把在线状态提升为 true，不覆盖真实失败留下的 false。
      set((s) => {
        const map = { ...s.serverOnline }
        for (const st of list) if (st.online) map[st.serverId] = true
        return { serverOnline: map }
      })
    } catch {
      /* 忽略 */
    }
  },

  refreshTables: async () => {
    const connId = get().activeConnectionId
    if (!connId) return
    set({ loadingTables: true, tableError: null })
    try {
      const tables = await api.db.tables(connId)
      set({ tables })
    } catch (err) {
      set({
        tables: [],
        tableError: err instanceof Error ? err.message : String(err)
      })
    } finally {
      set({ loadingTables: false })
    }
  },

  newQuery: (sql = '', title) => {
    const tab = freshQuery(title ?? `查询 ${seq}`, sql)
    seq += 1
    set((s) => ({
      queryTabs: [...s.queryTabs, tab],
      activeQueryTabId: tab.id,
      centerView: 'query'
    }))
  },

  closeQueryTab: (id) => {
    const { queryTabs, activeQueryTabId } = get()
    const remaining = queryTabs.filter((t) => t.id !== id)
    if (remaining.length === 0) {
      const fresh = freshQuery('查询 1')
      set({ queryTabs: [fresh], activeQueryTabId: fresh.id })
      return
    }
    const idx = queryTabs.findIndex((t) => t.id === id)
    set({
      queryTabs: remaining,
      activeQueryTabId:
        activeQueryTabId === id
          ? (remaining[Math.min(idx, remaining.length - 1)]?.id ?? null)
          : activeQueryTabId
    })
  },

  setActiveQueryTab: (id) => set({ activeQueryTabId: id, centerView: 'query' }),

  updateTabSql: (id, sql) =>
    set((s) => ({
      queryTabs: s.queryTabs.map((t) => (t.id === id ? { ...t, sql } : t))
    })),

  setActiveSet: (id, index) =>
    set((s) => ({
      queryTabs: s.queryTabs.map((t) => (t.id === id ? { ...t, activeSet: index } : t))
    })),

  runQuery: async (id, overrideSql) => {
    const connId = get().activeConnectionId
    const tab = get().queryTabs.find((t) => t.id === id)
    if (!connId || !tab || tab.running) return
    const sql = (overrideSql ?? tab.sql).trim()
    if (!sql) return
    const queryId = uid('exec')
    const patch = (p: Partial<QueryTab>): void =>
      set((s) => ({ queryTabs: s.queryTabs.map((t) => (t.id === id ? { ...t, ...p } : t)) }))

    patch({ running: true, queryId, error: null, startedAt: Date.now() })
    try {
      const result = await api.db.query(queryId, connId, sql)
      const firstSelect = result.sets.findIndex((s) => s.rows.length > 0)
      patch({
        running: false,
        result,
        error: null,
        queryId: null,
        activeSet: firstSelect >= 0 ? firstSelect : 0
      })
      get().refreshHistory().catch(() => undefined)
    } catch (err) {
      patch({
        running: false,
        queryId: null,
        error: err instanceof Error ? err.message : String(err)
      })
      get().refreshHistory().catch(() => undefined)
    }
  },

  cancelQuery: async (id) => {
    const tab = get().queryTabs.find((t) => t.id === id)
    if (tab?.queryId) await api.db.cancel(tab.queryId).catch(() => undefined)
  },

  openTable: async (table, schema, column) => {
    const connId = get().activeConnectionId
    if (!connId) return
    const existing = get().dataTabs.find(
      (t) => t.connectionId === connId && t.table === table && t.schema === schema
    )
    if (existing) {
      set((s) => ({
        centerView: 'data',
        activeDataTabId: existing.id,
        dataTabs: s.dataTabs.map((t) =>
          t.id === existing.id ? { ...t, onlyColumn: column ?? null } : t
        )
      }))
      return
    }
    const tab: DataTab = {
      id: uid('d'),
      title: table,
      connectionId: connId,
      table,
      schema,
      data: null,
      limit: 100,
      offset: 0,
      orderBy: undefined,
      orderDir: 'asc',
      filter: '',
      loading: true,
      error: null,
      dirty: {},
      onlyColumn: column ?? null
    }
    set((s) => ({
      dataTabs: [...s.dataTabs, tab],
      activeDataTabId: tab.id,
      centerView: 'data'
    }))
    await get().loadTableData(tab.id)
  },

  closeDataTab: (id) => {
    const { dataTabs, activeDataTabId } = get()
    const remaining = dataTabs.filter((t) => t.id !== id)
    set({
      dataTabs: remaining,
      activeDataTabId:
        activeDataTabId === id ? (remaining[remaining.length - 1]?.id ?? null) : activeDataTabId,
      centerView: remaining.length === 0 ? 'query' : get().centerView
    })
  },

  setOnlyColumn: (tabId, column) =>
    set((s) => ({
      dataTabs: s.dataTabs.map((t) => (t.id === tabId ? { ...t, onlyColumn: column } : t))
    })),

  setActiveDataTab: (id) => set({ activeDataTabId: id, centerView: 'data' }),

  loadTableData: async (id, patch) => {
    const tab = get().dataTabs.find((t) => t.id === id)
    if (!tab) return
    const next = { ...tab, ...patch }
    const update = (p: Partial<DataTab>): void =>
      set((s) => ({ dataTabs: s.dataTabs.map((t) => (t.id === id ? { ...t, ...p } : t)) }))
    update({ ...patch, loading: true, error: null })
    try {
      const data = await api.db.tableData(next.connectionId, {
        table: next.table,
        schema: next.schema,
        limit: next.limit,
        offset: next.offset,
        orderBy: next.orderBy,
        orderDir: next.orderDir,
        filter: next.filter
      })
      update({ data, loading: false, dirty: {} })
    } catch (err) {
      update({ loading: false, error: err instanceof Error ? err.message : String(err) })
    }
  },

  editCell: (tabId, rowIndex, column, value) =>
    set((s) => ({
      dataTabs: s.dataTabs.map((t) =>
        t.id === tabId
          ? { ...t, dirty: { ...t.dirty, [rowIndex]: { ...(t.dirty[rowIndex] ?? {}), [column]: value } } }
          : t
      )
    })),

  commitEdits: async (tabId) => {
    const tab = get().dataTabs.find((t) => t.id === tabId)
    if (!tab?.data) return
    const pk = tab.data.primaryKeys
    if (pk.length === 0) {
      get().showToast('该表没有主键，无法安全地更新行', 'error')
      return
    }
    const entries = Object.entries(tab.dirty)
    let ok = 0
    let failed = 0
    let firstError = ''
    for (const [rowIdx, changes] of entries) {
      const row = tab.data.rows[Number(rowIdx)]
      if (!row) continue
      const primaryKey: Record<string, unknown> = {}
      for (const k of pk) primaryKey[k] = row[k]
      try {
        await api.db.updateRow(tab.connectionId, {
          table: tab.table,
          schema: tab.schema,
          primaryKey,
          changes
        })
        ok += 1
      } catch (err) {
        failed += 1
        if (!firstError) firstError = err instanceof Error ? err.message : String(err)
      }
    }
    if (failed === 0) {
      get().showToast(`已提交 ${ok} 行修改`, 'ok')
    } else {
      get().showToast(`成功 ${ok} 行，失败 ${failed} 行：${firstError}`, 'error')
    }
    await get().loadTableData(tabId)
  },

  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  // 右侧两个面板共享同一块宽度，同时打开会把中心区挤没
  setAiOpen: (open) => set(open ? { aiOpen: true, historyOpen: false } : { aiOpen: open }),
  setHistoryOpen: (open) => set(open ? { historyOpen: true, aiOpen: false } : { historyOpen: open }),
  setCommandOpen: (open) => set({ commandOpen: open }),

  showToast: (text, kind = 'info') => {
    const toast = { id: Date.now(), kind, text }
    set({ toast })
    setTimeout(() => {
      if (get().toast?.id === toast.id) set({ toast: null })
    }, 3500)
  },

  updateSettings: async (patch) => {
    const settings = await api.settings.update(patch)
    set({ settings })
  },

  refreshHistory: async () => set({ history: await api.history.list() }),
  clearHistory: async () => {
    await api.history.clear()
    set({ history: [] })
  }
}))

export function dbTypeOf(connections: DatabaseConnectionConfig[], id: string | null): DbType {
  return connections.find((c) => c.id === id)?.type ?? 'mysql'
}

export function activeQueryTab(s: AppState): QueryTab | undefined {
  return s.queryTabs.find((t) => t.id === s.activeQueryTabId) ?? s.queryTabs[0]
}

export function activeDataTab(s: AppState): DataTab | undefined {
  return s.dataTabs.find((t) => t.id === s.activeDataTabId) ?? s.dataTabs[s.dataTabs.length - 1]
}
