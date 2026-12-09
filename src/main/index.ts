import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import path from 'node:path'
import {
  addHistory,
  clearHistory,
  closeAllConnections,
  closeConnection,
  loadStore,
  removeConnection,
  removeServer,
  testConnection,
  testDraftConnection,
  updateSettings,
  upsertConnection,
  upsertServer,
  getDriver
} from './store'
import { closeAllTunnels, testSshConnection } from './tunnel'
import { cancelAi, listModels, streamAi } from './ai'
import {
  closeAllTerminals,
  closeServerTerminals,
  closeTerminal,
  openTerminal,
  resizeTerminal,
  writeTerminal
} from './terminal'
import {
  closeAllSessions,
  closeSession,
  collectMetrics,
  execCommand,
  getSession,
  isSessionOpen
} from './ssh'
import { checkForUpdates, getUpdateStatus, installUpdate, startAutoUpdate } from './updater'
import type {
  AiRequest,
  AppSettings,
  ListModelsRequest,
  DatabaseConnectionConfig,
  IpcResult,
  QueryHistoryEntry,
  ServerConfig,
  TableDataRequest
} from '../shared/types'

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data }
}

function fail(err: unknown): IpcResult<never> {
  return { ok: false, error: err instanceof Error ? err.message : String(err) }
}

function handle<T>(channel: string, fn: (...args: never[]) => Promise<T> | T): void {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return ok(await fn(...(args as never[])))
    } catch (err) {
      return fail(err)
    }
  })
}

const runningQueries = new Map<string, AbortController>()

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    backgroundColor: '#060607',
    title: 'HStackPie',
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true
    }
  })

  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  registerIpc()
  createWindow()
  startAutoUpdate()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  void closeAllConnections()
  closeAllTunnels()
  closeAllTerminals()
  closeAllSessions()
})

function registerIpc(): void {
  // 服务器
  handle('servers:list', () => loadStore().servers)
  handle('servers:save', (server: ServerConfig) => {
    upsertServer(server)
    return true
  })
  handle('servers:remove', (id: string) => {
    closeServerTerminals(id)
    removeServer(id)
    return true
  })
  handle('servers:test', (server: ServerConfig) => testSshConnection(server))

  // 服务器操作
  handle('server:exec', async (serverId: string, command: string) => {
    const server = loadStore().servers.find((s) => s.id === serverId)
    if (!server) throw new Error('服务器不存在')
    return execCommand(server, command, { timeoutMs: 60000 })
  })
  handle('server:metrics', async (serverId: string) => {
    const server = loadStore().servers.find((s) => s.id === serverId)
    if (!server) throw new Error('服务器不存在')
    return collectMetrics(server)
  })
  handle('server:connect', async (serverId: string) => {
    const server = loadStore().servers.find((s) => s.id === serverId)
    if (!server) throw new Error('服务器不存在')
    const started = Date.now()
    await getSession(server)
    return { ok: true, latencyMs: Date.now() - started }
  })
  handle('server:disconnect', (serverId: string) => {
    closeServerTerminals(serverId)
    closeSession(serverId)
    return true
  })
  handle('server:is-connected', (serverId: string) => isSessionOpen(serverId))

  // 自动更新
  handle('update:status', () => getUpdateStatus())
  handle('update:check', () => checkForUpdates())
  handle('update:install', () => {
    installUpdate()
    return true
  })

  // 剪贴板（终端右键菜单用）
  handle('clipboard:read', () => clipboard.readText())
  handle('clipboard:write', (text: string) => {
    clipboard.writeText(String(text ?? ''))
    return true
  })

  // 交互式终端（像 Xshell）：只在允许写操作时开放，因为终端里的命令无法逐条检查
  ipcMain.handle('term:open', async (event, serverId: string, cols: number, rows: number) => {
    try {
      const store = loadStore()
      if (!store.settings.allowWriteCommands) {
        throw new Error('只读模式下不能打开交互终端（终端里的命令无法逐条拦截）。可在「设置」里允许写操作后再用。')
      }
      const server = store.servers.find((s) => s.id === serverId)
      if (!server) throw new Error('服务器不存在')
      return ok(await openTerminal(server, event.sender, cols, rows))
    } catch (err) {
      return fail(err)
    }
  })
  ipcMain.on('term:write', (_e, id: string, data: string) => writeTerminal(id, data))
  ipcMain.on('term:resize', (_e, id: string, cols: number, rows: number) =>
    resizeTerminal(id, cols, rows)
  )
  ipcMain.on('term:close', (_e, id: string) => closeTerminal(id))
  handle('server:status-all', () => {
    return loadStore().servers.map((s) => ({
      serverId: s.id,
      online: isSessionOpen(s.id)
    }))
  })

  // 连接
  handle('connections:list', () => loadStore().connections)
  handle('connections:save', (conn: DatabaseConnectionConfig) => {
    upsertConnection(conn)
    return true
  })
  handle('connections:remove', (id: string) => {
    removeConnection(id)
    return true
  })
  handle('connections:close', (id: string) => closeConnection(id))
  handle('connections:test', (id: string) => testConnection(id))
  handle('connections:test-draft', (conn: DatabaseConnectionConfig, server?: ServerConfig) =>
    testDraftConnection(conn, server)
  )

  // 查询
  handle('db:query', async (queryId: string, connectionId: string, sql: string) => {
    const driver = await getDriver(connectionId)
    const controller = new AbortController()
    runningQueries.set(queryId, controller)
    const started = Date.now()
    try {
      const result = await driver.query(sql, controller.signal)
      addHistory({
        id: queryId,
        connectionId,
        sql,
        success: true,
        durationMs: result.durationMs,
        rowCount: result.sets.reduce((a, s) => a + s.rowCount, 0),
        at: Date.now()
      })
      return result
    } catch (err) {
      addHistory({
        id: queryId,
        connectionId,
        sql,
        success: false,
        durationMs: Date.now() - started,
        rowCount: 0,
        at: Date.now()
      })
      throw err
    } finally {
      runningQueries.delete(queryId)
    }
  })
  handle('db:cancel', (queryId: string) => {
    runningQueries.get(queryId)?.abort()
    return true
  })

  handle('db:tables', async (id: string) => (await getDriver(id)).listTables())
  handle('db:describe', async (id: string, table: string, schema?: string) =>
    (await getDriver(id)).describeTable(table, schema)
  )
  handle('db:schema-ddl', async (id: string) => (await getDriver(id)).getSchemaDdl())
  handle('db:table-data', async (id: string, req: TableDataRequest) =>
    (await getDriver(id)).fetchTableData(req)
  )
  handle(
    'db:update-row',
    async (
      id: string,
      mutation: {
        table: string
        schema?: string
        primaryKey: Record<string, unknown>
        changes: Record<string, unknown>
      }
    ) => (await getDriver(id)).updateRow(mutation)
  )

  // 历史
  handle('history:list', () => loadStore().history)
  handle('history:clear', () => {
    clearHistory()
    return true
  })

  // 设置
  handle('settings:get', () => loadStore().settings)
  handle('settings:update', (settings: Partial<AppSettings>) => updateSettings(settings))

  // AI（流式）
  ipcMain.on('ai:run', (event, req: AiRequest) => {
    void streamAi(req, event.sender, (id) => loadStore().servers.find((s) => s.id === id))
  })
  ipcMain.on('ai:cancel', (_event, requestId: string) => cancelAi(requestId))
  handle('ai:list-models', (req: ListModelsRequest) => listModels(req))

  // 系统对话框
  handle('dialog:pick-sqlite-file', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择 SQLite 数据库文件',
      properties: ['openFile'],
      filters: [
        { name: 'SQLite', extensions: ['db', 'sqlite', 'sqlite3', 'db3'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  handle('dialog:pick-sqlite-save', async () => {
    const result = await dialog.showSaveDialog({
      title: '新建 SQLite 数据库',
      filters: [{ name: 'SQLite', extensions: ['db'] }]
    })
    return result.canceled ? null : (result.filePath ?? null)
  })
  handle('dialog:pick-private-key', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择私钥文件',
      properties: ['openFile'],
      filters: [{ name: '所有文件', extensions: ['*'] }]
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  handle('dialog:save-export', async (defaultName: string, content: string) => {
    const result = await dialog.showSaveDialog({
      title: '导出',
      defaultPath: defaultName,
      filters: [
        { name: 'CSV', extensions: ['csv'] },
        { name: 'JSON', extensions: ['json'] },
        { name: 'SQL', extensions: ['sql'] }
      ]
    })
    if (result.canceled || !result.filePath) return null
    const { writeFileSync } = await import('node:fs')
    writeFileSync(result.filePath, content, 'utf-8')
    return result.filePath
  })
}
