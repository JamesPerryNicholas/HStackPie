import { detectStatementType } from './drivers/base'

/** 拦截写操作和有副作用的函数；按关键字判断，宁可误拦 */
const SQL_WRITE_WORDS =
  /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|merge|upsert|attach|detach|vacuum|reindex|call|exec|execute|lock|copy|load|handler|into|setval|nextval|lo_import|lo_export|pg_read_file|pg_terminate_backend|pg_cancel_backend|dblink|load_file|sleep|pg_sleep|benchmark)\b/i

export function checkReadOnlySql(sql: string): string | null {
  const s = sql.trim().replace(/;\s*$/, '')
  if (!s) return '语句为空'
  // 去掉字符串字面量和注释后再检查，避免误判
  const bare = s
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, '""')
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  if (bare.includes(';')) return '一次只能执行一条语句'
  if (detectStatementType(bare) !== 'select') return '只允许只读查询（SELECT / WITH / EXPLAIN / SHOW 等）'
  const hit = bare.match(SQL_WRITE_WORDS)
  if (hit) return `包含写操作或有副作用的关键字「${hit[1]}」，已拦截`
  return null
}
