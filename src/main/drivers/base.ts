import type {
  QueryResult,
  ResultSet,
  SchemaTable,
  SchemaTableColumnInfo,
  TableColumn,
  TableDataRequest,
  TableDataResult
} from '../../shared/types'

export interface Driver {
  test(): Promise<{ serverVersion: string }>
  query(sql: string, signal?: AbortSignal): Promise<QueryResult>
  listTables(): Promise<SchemaTable[]>
  describeTable(table: string, schema?: string): Promise<TableColumn[]>
  getSchemaDdl(): Promise<string>
  fetchTableData(req: TableDataRequest): Promise<TableDataResult>
  updateRow(mutation: {
    table: string
    schema?: string
    primaryKey: Record<string, unknown>
    changes: Record<string, unknown>
  }): Promise<number>
  close(): Promise<void>
}

const SELECT_LIKE = /^(select|show|describe|desc|explain|with|pragma|values|table)\b/i

export function detectStatementType(sql: string): string {
  const s = sql.trim().replace(/^\(+/, '').replace(/^--[^\n]*\n/, '').trim()
  if (SELECT_LIKE.test(s)) return 'select'
  if (/^(insert|update|delete|replace|upsert|merge)\b/i.test(s)) return 'mutate'
  if (/^(create|alter|drop|truncate|rename|comment|vacuum|analyze)\b/i.test(s)) return 'ddl'
  return 'other'
}

export function normalizeValue(v: unknown): unknown {
  if (v === null || v === undefined) return null
  if (Buffer.isBuffer(v)) return `[binary ${v.length}B]`
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'bigint') return v.toString()
  if (Array.isArray(v)) return JSON.stringify(v)
  if (typeof v === 'object') return JSON.stringify(v)
  return v
}

export function normalizeRows(rows: unknown[]): Array<Record<string, unknown>> {
  return rows.map((row) => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
      out[k] = normalizeValue(v)
    }
    return out
  })
}

export function columnsOf(rows: Array<Record<string, unknown>>): string[] {
  return rows.length > 0 ? Object.keys(rows[0]) : Object.create(null) as string[]
}

export function emptyResult(durationMs: number): QueryResult {
  return { sets: [], durationMs }
}

export function makeSet(
  sql: string,
  rows: unknown[] | null,
  extra: Partial<ResultSet> = {}
): ResultSet {
  if (rows === null) {
    return {
      sql,
      columns: [],
      rows: [],
      rowCount: 0,
      durationMs: 0,
      statementType: detectStatementType(sql),
      ...extra
    }
  }
  const normalized = normalizeRows(rows)
  return {
    sql,
    columns: columnsOf(normalized),
    rows: normalized,
    rowCount: normalized.length,
    durationMs: 0,
    statementType: detectStatementType(sql),
    ...extra
  }
}

/** 拆分多语句；正确处理引号、反引号、注释、PostgreSQL $$ 块 */
export function splitStatements(sql: string): string[] {
  const out: string[] = []
  let buf = ''
  let i = 0
  let quote: string | null = null
  let blockComment = false
  let lineComment = false
  let dollarTag: string | null = null

  while (i < sql.length) {
    const ch = sql[i]
    const next = sql[i + 1]

    if (lineComment) {
      buf += ch
      if (ch === '\n') lineComment = false
      i += 1
      continue
    }
    if (blockComment) {
      buf += ch
      if (ch === '*' && next === '/') {
        buf += next
        i += 2
        blockComment = false
        continue
      }
      i += 1
      continue
    }
    if (dollarTag) {
      if (sql.startsWith(dollarTag, i)) {
        buf += dollarTag
        i += dollarTag.length
        dollarTag = null
        continue
      }
      buf += ch
      i += 1
      continue
    }
    if (quote) {
      buf += ch
      if (ch === '\\' && quote === "'") {
        buf += next ?? ''
        i += 2
        continue
      }
      if (ch === quote) {
        if (next === quote) {
          buf += next
          i += 2
          continue
        }
        quote = null
      }
      i += 1
      continue
    }

    if (ch === '-' && next === '-') {
      buf += '--'
      i += 2
      lineComment = true
      continue
    }
    if (ch === '/' && next === '*') {
      buf += '/*'
      i += 2
      blockComment = true
      continue
    }
    if (ch === '$') {
      const m = /^\$[A-Za-z_]*\$/.exec(sql.slice(i))
      if (m) {
        dollarTag = m[0]
        buf += dollarTag
        i += dollarTag.length
        continue
      }
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      buf += ch
      i += 1
      continue
    }
    if (ch === ';') {
      if (buf.trim()) out.push(buf.trim())
      buf = ''
      i += 1
      continue
    }
    buf += ch
    i += 1
  }
  if (buf.trim()) out.push(buf.trim())
  return out.filter((s) => s.replace(/--[^\n]*/g, '').trim().length > 0)
}

export function quoteIdent(ident: string, style: 'mysql' | 'pg' | 'sqlite' = 'pg'): string {
  if (style === 'mysql') return `\`${ident.replace(/`/g, '``')}\``
  return `"${ident.replace(/"/g, '""')}"`
}

export function qualified(
  table: string,
  schema: string | undefined,
  style: 'mysql' | 'pg' | 'sqlite'
): string {
  return schema ? `${quoteIdent(schema, style)}.${quoteIdent(table, style)}` : quoteIdent(table, style)
}

export function buildTableSelect(req: TableDataRequest, style: 'mysql' | 'pg' | 'sqlite'): string {
  const target = qualified(req.table, req.schema, style)
  const where = req.filter?.trim() ? ` WHERE ${req.filter.trim()}` : ''
  const order = req.orderBy
    ? ` ORDER BY ${quoteIdent(req.orderBy, style)} ${req.orderDir === 'desc' ? 'DESC' : 'ASC'}`
    : ''
  return `SELECT * FROM ${target}${where}${order} LIMIT ${req.limit} OFFSET ${req.offset}`
}

export function primaryKeyColumn(columns: SchemaTableColumnInfo[], pks: string[]): string[] {
  void columns
  return pks
}
