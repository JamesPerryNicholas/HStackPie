import sqliteWasm from 'node-sqlite3-wasm'
import path from 'node:path'
import fs from 'node:fs'
import type {
  QueryResult,
  ResultSet,
  SchemaTable,
  SchemaTableColumnInfo,
  TableColumn,
  TableDataRequest,
  TableDataResult
} from '../../shared/types'
import type { Driver } from './base'
import {
  buildTableSelect,
  detectStatementType,
  makeSet,
  normalizeRows,
  qualified,
  quoteIdent,
  splitStatements
} from './base'

const { Database } = sqliteWasm as typeof import('node-sqlite3-wasm')
type DatabaseInstance = InstanceType<typeof Database>

function resolveDbPath(dbPath: string): string {
  if (dbPath === ':memory:' || dbPath.startsWith('file:')) return dbPath
  if (path.isAbsolute(dbPath)) return dbPath
  return path.join(process.env.USERPROFILE ?? process.cwd(), dbPath)
}

export class SqliteDriver implements Driver {
  private db: DatabaseInstance | null = null

  constructor(private dbPath: string) {}

  private open(): DatabaseInstance {
    if (!this.db) {
      const target = resolveDbPath(this.dbPath)
      if (target !== ':memory:') fs.mkdirSync(path.dirname(target), { recursive: true })
      this.db = new Database(target)
      this.db.exec('PRAGMA foreign_keys = ON')
    }
    return this.db
  }

  async test(): Promise<{ serverVersion: string }> {
    const db = this.open()
    const row = db.get('SELECT sqlite_version() AS v') as { v: string }
    return { serverVersion: `SQLite ${row.v}` }
  }

  async query(sql: string, signal?: AbortSignal): Promise<QueryResult> {
    const db = this.open()
    const started = Date.now()
    const sets: ResultSet[] = []

    for (const stmt of splitStatements(sql)) {
      if (signal?.aborted) throw new Error('查询已取消')
      const t0 = Date.now()
      const type = detectStatementType(stmt)
      if (type === 'select') {
        const rows = db.all(stmt) as unknown[]
        const set = makeSet(stmt, rows)
        set.durationMs = Date.now() - t0
        sets.push(set)
      } else {
        db.run(stmt)
        const changes = db.get('SELECT changes() AS c') as { c: number }
        const set = makeSet(stmt, null, { affectedRows: changes.c })
        set.durationMs = Date.now() - t0
        sets.push(set)
      }
    }
    return { sets, durationMs: Date.now() - started }
  }

  async listTables(): Promise<SchemaTable[]> {
    const db = this.open()
    const rows = db.all(
      `SELECT name, type FROM sqlite_master
       WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%'
       ORDER BY name`
    ) as Array<{ name: string; type: string }>
    return rows.map((r) => ({ name: r.name, type: r.type === 'view' ? 'view' : 'table' }))
  }

  async describeTable(table: string): Promise<TableColumn[]> {
    const db = this.open()
    const cols = db.all(`PRAGMA table_info(${quoteIdent(table, 'sqlite')})`) as Array<{
      name: string
      type: string
      notnull: number
      dflt_value: string | null
      pk: number
    }>
    return cols.map((c) => ({
      name: c.name,
      dataType: c.type || 'ANY',
      nullable: c.notnull === 0,
      defaultValue: c.dflt_value,
      isPrimaryKey: c.pk > 0,
      autoIncrement: /INTEGER/i.test(c.type) && String(c.dflt_value ?? '') === ''
    }))
  }

  async getSchemaDdl(): Promise<string> {
    const db = this.open()
    const rows = db.all(
      `SELECT sql FROM sqlite_master
       WHERE type IN ('table', 'view', 'index') AND sql IS NOT NULL
       ORDER BY type DESC, name`
    ) as Array<{ sql: string }>
    return rows.map((r) => `${r.sql};`).join('\n\n')
  }

  async fetchTableData(req: TableDataRequest): Promise<TableDataResult> {
    const db = this.open()
    const started = Date.now()
    const rows = db.all(buildTableSelect(req, 'sqlite')) as unknown[]

    const countRow = db.get(
      `SELECT COUNT(*) AS c FROM ${qualified(req.table, req.schema, 'sqlite')}${
        req.filter?.trim() ? ` WHERE ${req.filter.trim()}` : ''
      }`
    ) as { c: number }
    const total = Number(countRow?.c ?? 0)

    const info = db.all(`PRAGMA table_info(${quoteIdent(req.table, 'sqlite')})`) as Array<{
      name: string
      type: string
      notnull: number
      pk: number
    }>
    const columns: SchemaTableColumnInfo[] = info.map((c) => ({
      name: c.name,
      dataType: c.type || 'ANY',
      nullable: c.notnull === 0
    }))
    const primaryKeys = info.filter((c) => c.pk > 0).map((c) => c.name)

    return {
      columns,
      rows: normalizeRows(rows),
      total,
      primaryKeys,
      durationMs: Date.now() - started
    }
  }

  async updateRow(m: {
    table: string
    schema?: string
    primaryKey: Record<string, unknown>
    changes: Record<string, unknown>
  }): Promise<number> {
    const db = this.open()
    const keys = Object.keys(m.changes)
    if (keys.length === 0) return 0
    const setClause = keys.map((k) => `${quoteIdent(k, 'sqlite')} = ?`).join(', ')
    const pkKeys = Object.keys(m.primaryKey)
    const whereClause = pkKeys.map((k) => `${quoteIdent(k, 'sqlite')} = ?`).join(' AND ')
    db.run(
      `UPDATE ${qualified(m.table, m.schema, 'sqlite')} SET ${setClause} WHERE ${whereClause}`,
      [...keys.map((k) => m.changes[k]), ...pkKeys.map((k) => m.primaryKey[k])] as never[]
    )
    const changes = db.get('SELECT changes() AS c') as { c: number }
    return changes.c
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close()
      this.db = null
    }
  }
}
