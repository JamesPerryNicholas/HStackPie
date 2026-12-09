import path from 'node:path'
import fs from 'node:fs'
import { app } from 'electron'
import type {
  AppSettings,
  DatabaseConnectionConfig,
  DbType,
  QueryHistoryEntry,
  ServerConfig,
  TestConnectionResult
} from '../shared/types'
import { ensureTunnel } from './tunnel'
import { isEncrypted, mapSecrets, openSecret, sealSecret } from './secrets'
import type { Driver } from './drivers/base'
import { MysqlDriver } from './drivers/mysql'
import { PostgresDriver } from './drivers/postgres'
import { SqliteDriver } from './drivers/sqlite'

const storeFile = (): string => path.join(app.getPath('userData'), 'hstackpie-store.json')

/**
 * 应用从 StackPie 更名为 HStackPie 后 userData 目录会变，
 * 首次启动时把旧目录的配置迁移过来，避免用户的连接与 Key 丢失。
 */
function migrateLegacyStore(): void {
  if (fs.existsSync(storeFile())) return
  const legacyDir = path.join(app.getPath('appData'), 'StackPie')
  const legacyFile = path.join(legacyDir, 'stackpie-store.json')
  if (!fs.existsSync(legacyFile)) return
  try {
    fs.mkdirSync(path.dirname(storeFile()), { recursive: true })
    fs.copyFileSync(legacyFile, storeFile())
  } catch {
    /* 迁移失败不影响启动，用户重新配置即可 */
  }
}

interface Store {
  servers: ServerConfig[]
  connections: DatabaseConnectionConfig[]
  settings: AppSettings
  history: QueryHistoryEntry[]
}

const emptyStore = (): Store => ({
  servers: [],
  connections: [],
  settings: {
    aiModel: 'claude-opus-5-5',
    aiEffort: 'medium',
    fontSize: 13
  },
  history: []
})

let cache: Store | null = null

/** 需要加密保存的字段 */
const SERVER_SECRETS = ['password', 'privateKey', 'passphrase'] as const
const CONN_SECRETS = ['password'] as const
const SETTINGS_SECRETS = ['anthropicApiKey', 'openaiApiKey'] as const

function mapStoreSecrets(store: Store, fn: (v: string | undefined) => string | undefined): Store {
  return {
    ...store,
    servers: store.servers.map((s) => mapSecrets(s, SERVER_SECRETS, fn)),
    connections: store.connections.map((c) => mapSecrets(c, CONN_SECRETS, fn)),
    settings: mapSecrets(store.settings, SETTINGS_SECRETS, fn)
  }
}

/** 文件里还有没加密的密码/Key（旧版本留下的） */
function hasPlainSecrets(store: Store): boolean {
  const plain = (v: unknown): boolean => typeof v === 'string' && v !== '' && !isEncrypted(v)
  return (
    store.servers.some((s) => SERVER_SECRETS.some((k) => plain(s[k]))) ||
    store.connections.some((c) => CONN_SECRETS.some((k) => plain(c[k]))) ||
    SETTINGS_SECRETS.some((k) => plain(store.settings[k]))
  )
}

export function loadStore(): Store {
  if (cache) return cache
  migrateLegacyStore()
  let onDisk: Store
  try {
    const raw = fs.readFileSync(storeFile(), 'utf-8')
    const parsed = JSON.parse(raw) as Partial<Store>
    onDisk = {
      servers: parsed.servers ?? [],
      connections: parsed.connections ?? [],
      settings: { ...emptyStore().settings, ...(parsed.settings ?? {}) },
      history: parsed.history ?? []
    }
  } catch {
    onDisk = emptyStore()
  }
  // 内存里用明文；旧文件里的明文密码顺手加密写回
  cache = mapStoreSecrets(onDisk, openSecret)
  if (hasPlainSecrets(onDisk)) {
    try {
      saveStore(cache)
    } catch {
      /* 写不进去也不影响使用，下次保存时再加密 */
    }
  }
  return cache
}

export function saveStore(store: Store): void {
  cache = store
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true })
  const sealed = mapStoreSecrets(store, sealSecret)
  // 先写临时文件再替换，避免写到一半断电把配置弄坏
  const tmp = `${storeFile()}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(sealed, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, storeFile())
}

export function upsertServer(server: ServerConfig): void {
  const store = loadStore()
  const idx = store.servers.findIndex((s) => s.id === server.id)
  if (idx >= 0) store.servers[idx] = server
  else store.servers.push(server)
  saveStore(store)
}

export function removeServer(id: string): void {
  const store = loadStore()
  store.servers = store.servers.filter((s) => s.id !== id)
  store.connections = store.connections.filter((c) => c.serverId !== id)
  saveStore(store)
}

export function upsertConnection(conn: DatabaseConnectionConfig): void {
  const store = loadStore()
  const idx = store.connections.findIndex((c) => c.id === conn.id)
  if (idx >= 0) store.connections[idx] = conn
  else store.connections.push(conn)
  saveStore(store)
  void closeConnection(conn.id)
}

export function removeConnection(id: string): void {
  const store = loadStore()
  store.connections = store.connections.filter((c) => c.id !== id)
  saveStore(store)
  void closeConnection(id)
}

export function updateSettings(settings: Partial<AppSettings>): AppSettings {
  const store = loadStore()
  store.settings = { ...store.settings, ...settings }
  saveStore(store)
  return store.settings
}

export function addHistory(entry: QueryHistoryEntry): QueryHistoryEntry[] {
  const store = loadStore()
  store.history.unshift(entry)
  store.history = store.history.slice(0, 500)
  saveStore(store)
  return store.history
}

export function clearHistory(): void {
  const store = loadStore()
  store.history = []
  saveStore(store)
}

const drivers = new Map<string, Driver>()

async function buildDriver(conn: DatabaseConnectionConfig): Promise<Driver> {
  const store = loadStore()
  let host = conn.host
  let port = conn.port

  if (conn.serverId) {
    const server = store.servers.find((s) => s.id === conn.serverId)
    if (!server) throw new Error('绑定的服务器不存在，请检查 SSH 服务器配置')
    port = await ensureTunnel(server, conn.host, conn.port)
    host = '127.0.0.1'
  }
  return createDriver(conn, host, port)
}

export function createDriver(
  conn: DatabaseConnectionConfig,
  host = conn.host,
  port = conn.port
): Driver {
  if (conn.type === 'sqlite') return new SqliteDriver(conn.database)
  if (conn.type === 'mysql') {
    return new MysqlDriver({
      host,
      port,
      user: conn.username,
      password: conn.password,
      database: conn.database,
      charset: conn.charset,
      ssl: conn.ssl
    })
  }
  return new PostgresDriver({
    host,
    port,
    user: conn.username,
    password: conn.password,
    database: conn.database,
    ssl: conn.ssl
  })
}

export async function getDriver(configId: string): Promise<Driver> {
  const existing = drivers.get(configId)
  if (existing) return existing
  const conn = loadStore().connections.find((c) => c.id === configId)
  if (!conn) throw new Error('连接配置不存在')
  const driver = await buildDriver(conn)
  drivers.set(configId, driver)
  return driver
}

export async function closeConnection(configId: string): Promise<void> {
  const driver = drivers.get(configId)
  if (!driver) return
  drivers.delete(configId)
  await driver.close()
}

export async function closeAllConnections(): Promise<void> {
  await Promise.all([...drivers.values()].map((d) => d.close().catch(() => undefined)))
  drivers.clear()
}

export async function testConnection(configId: string): Promise<TestConnectionResult> {
  const started = Date.now()
  try {
    const driver = await getDriver(configId)
    const { serverVersion } = await driver.test()
    return { ok: true, message: '连接成功', serverVersion, latencyMs: Date.now() - started }
  } catch (err) {
    await closeConnection(configId)
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}

export async function testDraftConnection(
  conn: DatabaseConnectionConfig,
  server?: ServerConfig
): Promise<TestConnectionResult> {
  const started = Date.now()
  let driver: Driver | null = null
  try {
    let host = conn.host
    let port = conn.port
    if (conn.serverId && server) {
      port = await ensureTunnel(server, conn.host, conn.port)
      host = '127.0.0.1'
    } else if (conn.serverId) {
      const bound = loadStore().servers.find((s) => s.id === conn.serverId)
      if (bound) {
        port = await ensureTunnel(bound, conn.host, conn.port)
        host = '127.0.0.1'
      }
    }
    driver = createDriver(conn, host, port)
    const { serverVersion } = await driver.test()
    return { ok: true, message: '连接成功', serverVersion, latencyMs: Date.now() - started }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  } finally {
    await driver?.close().catch(() => undefined)
  }
}

export function dbTypeName(type: DbType): string {
  return type === 'mysql' ? 'MySQL' : type === 'postgres' ? 'PostgreSQL' : 'SQLite'
}
