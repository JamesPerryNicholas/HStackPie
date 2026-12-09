import mysql from 'mysql2/promise'
import type { Connection } from 'mysql2/promise'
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

interface MysqlOptions {
  host: string
  port: number
  user: string
  password?: string
  database: string
  charset?: string
  ssl?: boolean
}

export class MysqlDriver implements Driver {
  private conn: Connection | null = null
  private busy = false

  constructor(private opts: MysqlOptions) {}

  private async connection(): Promise<Connection> {
    if (!this.conn) {
      this.conn = await mysql.createConnection({
        host: this.opts.host,
        port: this.opts.port,
        user: this.opts.user,
        password: this.opts.password,
        database: this.opts.database || undefined,
        charset: this.opts.charset || 'utf8mb4',
        connectTimeout: 15000,
        multipleStatements: false,
        dateStrings: true,
        ssl: this.opts.ssl ? { rejectUnauthorized: false } : undefined
      })
      this.conn.on('error', () => {
        this.conn = null
      })
    }
    return this.conn
  }

  async test(): Promise<{ serverVersion: string }> {
    const conn = await this.connection()
    const [rows] = await conn.query('SELECT VERSION() AS v')
    const r = rows as Array<{ v: string }>
    return { serverVersion: `MySQL ${r[0]?.v ?? 'unknown'}` }
  }

  async query(sql: string, signal?: AbortSignal): Promise<QueryResult> {
    if (this.busy) throw new Error('上一个查询尚未结束')
    this.busy = true
    const started = Date.now()
    const onAbort = (): void => {
      void this.conn?.destroy()
      this.conn = null
    }
    signal?.addEventListener('abort', onAbort)

    try {
      const conn = await this.connection()
      const statements = splitStatements(sql)
      const sets: ResultSet[] = []

      for (const stmt of statements) {
        if (signal?.aborted) throw new Error('查询已取消')
        const t0 = Date.now()
        if (detectStatementType(stmt) === 'select') {
          const [rows] = await conn.query(stmt)
          const set = makeSet(stmt, rows as unknown[])
          set.durationMs = Date.now() - t0
          sets.push(set)
        } else {
          const [res] = await conn.query(stmt)
          const info = res as { affectedRows?: number; info?: string }
          const set = makeSet(stmt, null, {
            affectedRows: info.affectedRows,
            message: info.info || undefined
          })
          set.durationMs = Date.now() - t0
          sets.push(set)
        }
      }
      return { sets, durationMs: Date.now() - started }
    } finally {
      signal?.removeEventListener('abort', onAbort)
      this.busy = false
    }
  }

  async listTables(): Promise<SchemaTable[]> {
    const conn = await this.connection()
    const [rows] = await conn.query(
      `SELECT table_name AS name, table_type AS type, table_rows AS rowEstimate
       FROM information_schema.tables
       WHERE table_schema = ? ORDER BY table_name`,
      [this.opts.database]
    )
    return (rows as Array<{ name: string; type: string; rowEstimate: number | null }>).map((r) => ({
      name: r.name,
      type: r.type === 'VIEW' ? 'view' : 'table',
      rowEstimate: r.rowEstimate ?? undefined
    }))
  }

  async describeTable(table: string): Promise<TableColumn[]> {
    const conn = await this.connection()
    const [rows] = await conn.query(
      `SELECT c.column_name AS name, c.column_type AS dataType, c.is_nullable AS nullable,
              c.column_default AS defaultValue, c.column_key AS colKey, c.column_comment AS comment,
              c.extra AS extra
       FROM information_schema.columns c
       WHERE c.table_schema = ? AND c.table_name = ?
       ORDER BY c.ordinal_position`,
      [this.opts.database, table]
    )
    return (
      rows as Array<{
        name: string
        dataType: string
        nullable: string
        defaultValue: string | null
        colKey: string
        comment: string | null
        extra: string
      }>
    ).map((r) => ({
      name: r.name,
      dataType: r.dataType,
      nullable: r.nullable === 'YES',
      defaultValue: r.defaultValue,
      isPrimaryKey: r.colKey === 'PRI',
      comment: r.comment || null,
      autoIncrement: /auto_increment/i.test(r.extra ?? '')
    }))
  }

  async getSchemaDdl(): Promise<string> {
    const conn = await this.connection()
    const [tables] = await conn.query(
      `SELECT table_name AS name FROM information_schema.tables
       WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name`,
      [this.opts.database]
    )
    const parts: string[] = [`-- 数据库: ${this.opts.database}`]
    for (const t of tables as Array<{ name: string }>) {
      const [rows] = await conn.query(`SHOW CREATE TABLE \`${t.name.replace(/`/g, '``')}\``)
      const row = (rows as Array<Record<string, string>>)[0]
      if (row) parts.push(Object.values(row)[1] ?? '')
    }
    return parts.join('\n\n')
  }

  async fetchTableData(req: TableDataRequest): Promise<TableDataResult> {
    const conn = await this.connection()
    const started = Date.now()
    const select = buildTableSelect(req, 'mysql')
    const [rows] = await conn.query(select)
    const normalized = normalizeRows(rows as unknown[])

    const countSql = `SELECT COUNT(*) AS c FROM ${qualified(req.table, req.schema, 'mysql')}${
      req.filter?.trim() ? ` WHERE ${req.filter.trim()}` : ''
    }`
    const [countRows] = await conn.query(countSql)
    const total = Number((countRows as Array<{ c: number | string }>)[0]?.c ?? 0)

    const [colRows] = await conn.query(
      `SELECT column_name AS name, column_type AS dataType, is_nullable AS nullable, column_key AS colKey
       FROM information_schema.columns WHERE table_schema = ? AND table_name = ?
       ORDER BY ordinal_position`,
      [req.schema || this.opts.database, req.table]
    )
    const columns: SchemaTableColumnInfo[] = (
      colRows as Array<{ name: string; dataType: string; nullable: string; colKey: string }>
    ).map((c) => ({
      name: c.name,
      dataType: c.dataType,
      nullable: c.nullable === 'YES'
    }))
    const primaryKeys = (
      colRows as Array<{ name: string; colKey: string }>
    )
      .filter((c) => c.colKey === 'PRI')
      .map((c) => c.name)

    return { columns, rows: normalized, total, primaryKeys, durationMs: Date.now() - started }
  }

  async updateRow(m: {
    table: string
    schema?: string
    primaryKey: Record<string, unknown>
    changes: Record<string, unknown>
  }): Promise<number> {
    const conn = await this.connection()
    const keys = Object.keys(m.changes)
    if (keys.length === 0) return 0
    const setClause = keys.map((k) => `${quoteIdent(k, 'mysql')} = ?`).join(', ')
    const pkKeys = Object.keys(m.primaryKey)
    const whereClause = pkKeys.map((k) => `${quoteIdent(k, 'mysql')} = ?`).join(' AND ')
    const sql = `UPDATE ${qualified(m.table, m.schema, 'mysql')} SET ${setClause} WHERE ${whereClause}`
    const params = [...keys.map((k) => m.changes[k]), ...pkKeys.map((k) => m.primaryKey[k])]
    const [res] = await conn.query(sql, params)
    return (res as { affectedRows?: number }).affectedRows ?? 0
  }

  async close(): Promise<void> {
    if (this.conn) {
      await this.conn.end().catch(() => undefined)
      this.conn = null
    }
  }
}
