import pg from 'pg'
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

interface PgOptions {
  host: string
  port: number
  user: string
  password?: string
  database: string
  ssl?: boolean
}

export class PostgresDriver implements Driver {
  private client: pg.Client | null = null

  constructor(private opts: PgOptions) {}

  private async connection(): Promise<pg.Client> {
    if (!this.client) {
      const client = new pg.Client({
        host: this.opts.host,
        port: this.opts.port,
        user: this.opts.user,
        password: this.opts.password,
        database: this.opts.database || undefined,
        connectionTimeoutMillis: 15000,
        ssl: this.opts.ssl ? { rejectUnauthorized: false } : undefined
      })
      client.on('error', () => {
        this.client = null
      })
      await client.connect()
      this.client = client
    }
    return this.client
  }

  async test(): Promise<{ serverVersion: string }> {
    const client = await this.connection()
    const res = await client.query('SELECT version() AS v')
    const raw = String(res.rows[0]?.v ?? 'PostgreSQL')
    return { serverVersion: raw.split(',')[0] }
  }

  async query(sql: string, signal?: AbortSignal): Promise<QueryResult> {
    const started = Date.now()
    const client = await this.connection()
    const sets: ResultSet[] = []

    const onAbort = (): void => {
      // PostgreSQL：用后端 PID 取消
      void client
        .query('SELECT pg_cancel_backend(pg_backend_pid())')
        .catch(() => undefined)
    }
    signal?.addEventListener('abort', onAbort)

    try {
      for (const stmt of splitStatements(sql)) {
        if (signal?.aborted) throw new Error('查询已取消')
        const t0 = Date.now()
        if (detectStatementType(stmt) === 'select') {
          const res = await client.query(stmt)
          const set = makeSet(stmt, res.rows as unknown[])
          if (res.fields?.length) set.columns = res.fields.map((f: { name: string }) => f.name)
          if (!set.columns.length && res.fields?.length) set.columns = []
          set.durationMs = Date.now() - t0
          sets.push(set)
        } else {
          const res = await client.query(stmt)
          const set = makeSet(stmt, null, {
            affectedRows: res.rowCount ?? undefined,
            message: res.command || undefined
          })
          set.durationMs = Date.now() - t0
          sets.push(set)
        }
      }
      return { sets, durationMs: Date.now() - started }
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  async listTables(): Promise<SchemaTable[]> {
    const client = await this.connection()
    const res = await client.query(
      `SELECT table_schema AS schema, table_name AS name, table_type AS type
       FROM information_schema.tables
       WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
       ORDER BY table_schema, table_name`
    )
    return (res.rows as Array<{ schema: string; name: string; type: string }>).map((r) => ({
      schema: r.schema,
      name: r.name,
      type: r.type === 'VIEW' ? 'view' : 'table'
    }))
  }

  async describeTable(table: string, schema = 'public'): Promise<TableColumn[]> {
    const client = await this.connection()
    const res = await client.query(
      `SELECT c.column_name AS name, c.data_type AS "dataType",
              c.is_nullable = 'YES' AS nullable, c.column_default AS "defaultValue",
              c.column_default LIKE 'nextval%' AS "autoIncrement",
              EXISTS (
                SELECT 1 FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage kcu
                  ON tc.constraint_name = kcu.constraint_name
                 AND tc.table_schema = kcu.table_schema
                WHERE tc.constraint_type = 'PRIMARY KEY'
                  AND tc.table_schema = c.table_schema
                  AND tc.table_name = c.table_name
                  AND kcu.column_name = c.column_name
              ) AS "isPrimaryKey"
       FROM information_schema.columns c
       WHERE c.table_schema = $1 AND c.table_name = $2
       ORDER BY c.ordinal_position`,
      [schema, table]
    )
    return (res.rows as Array<TableColumn>).map((r) => ({
      ...r,
      nullable: Boolean(r.nullable),
      autoIncrement: Boolean(r.autoIncrement)
    }))
  }

  async getSchemaDdl(): Promise<string> {
    const client = await this.connection()
    const tables = await this.listTables()
    const parts: string[] = []
    for (const t of tables) {
      const cols = await this.describeTable(t.name, t.schema)
      const colLines = cols.map(
        (c) =>
          `  ${quoteIdent(c.name)} ${c.dataType}${c.nullable ? '' : ' NOT NULL'}${
            c.isPrimaryKey ? ' PRIMARY KEY' : ''
          }`
      )
      parts.push(
        `CREATE ${t.type === 'view' ? 'VIEW' : 'TABLE'} ${qualified(t.name, t.schema, 'pg')} (\n${colLines.join(
          ',\n'
        )}\n);`
      )
    }
    return parts.join('\n\n')
  }

  async fetchTableData(req: TableDataRequest): Promise<TableDataResult> {
    const client = await this.connection()
    const started = Date.now()
    const res = await client.query(buildTableSelect(req, 'pg'))
    const columns: SchemaTableColumnInfo[] = (res.fields ?? []).map(
      (f: { name: string; dataTypeID?: number }) => ({
        name: f.name,
        dataType: pgTypeName(f.dataTypeID),
        nullable: true
      })
    )

    const countRes = await client.query(
      `SELECT COUNT(*) AS c FROM ${qualified(req.table, req.schema, 'pg')}${
        req.filter?.trim() ? ` WHERE ${req.filter.trim()}` : ''
      }`
    )
    const total = Number(countRes.rows[0]?.c ?? 0)

    const pkRes = await client.query(
      `SELECT kcu.column_name AS name FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.constraint_type = 'PRIMARY KEY'
         AND tc.table_schema = $1 AND tc.table_name = $2
       ORDER BY kcu.ordinal_position`,
      [req.schema || 'public', req.table]
    )
    const primaryKeys = (pkRes.rows as Array<{ name: string }>).map((r) => r.name)

    return {
      columns,
      rows: normalizeRows(res.rows as unknown[]),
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
    const client = await this.connection()
    const keys = Object.keys(m.changes)
    if (keys.length === 0) return 0
    const params: unknown[] = []
    const setClause = keys
      .map((k) => {
        params.push(m.changes[k])
        return `${quoteIdent(k)} = $${params.length}`
      })
      .join(', ')
    const pkKeys = Object.keys(m.primaryKey)
    const whereClause = pkKeys
      .map((k) => {
        params.push(m.primaryKey[k])
        return `${quoteIdent(k)} = $${params.length}`
      })
      .join(' AND ')
    const res = await client.query(
      `UPDATE ${qualified(m.table, m.schema, 'pg')} SET ${setClause} WHERE ${whereClause}`,
      params
    )
    return res.rowCount ?? 0
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.end().catch(() => undefined)
      this.client = null
    }
  }
}

const PG_TYPES: Record<number, string> = {
  16: 'bool', 20: 'bigint', 21: 'smallint', 23: 'integer', 25: 'text', 114: 'json',
  700: 'real', 701: 'double', 1042: 'char', 1043: 'varchar', 1082: 'date',
  1083: 'time', 1114: 'timestamp', 1184: 'timestamptz', 1700: 'numeric', 3802: 'jsonb',
  2950: 'uuid'
}

function pgTypeName(id?: number): string {
  return (id && PG_TYPES[id]) || 'text'
}
