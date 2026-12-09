import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, KeyRound } from 'lucide-react'

export interface GridColumn {
  name: string
  dataType?: string
  isPrimaryKey?: boolean
  sortable?: boolean
}

interface Props {
  columns: GridColumn[]
  rows: Array<Record<string, unknown>>
  /** 行号起始值（分页时的全局行号） */
  rowOffset?: number
  orderBy?: string
  orderDir?: 'asc' | 'desc'
  onSort?: (column: string, dir: 'asc' | 'desc') => void
  /** 行内编辑 */
  editable?: boolean
  dirty?: Record<number, Record<string, unknown>>
  onEdit?: (rowIndex: number, column: string, value: unknown) => void
  selectedRow?: number | null
  onSelectRow?: (index: number) => void
  /** 双击行 */
  onRowDoubleClick?: (index: number) => void
}

export function DataGrid({
  columns,
  rows,
  rowOffset = 0,
  orderBy,
  orderDir,
  onSort,
  editable = false,
  dirty = {},
  onEdit,
  selectedRow,
  onSelectRow,
  onRowDoubleClick
}: Props): React.JSX.Element {
  const [editing, setEditing] = useState<{ row: number; col: string } | null>(null)
  const [copiedCell, setCopiedCell] = useState<string | null>(null)

  const numericCols = useMemo(() => {
    const set = new Set<string>()
    for (const c of columns) {
      if (!c.dataType) continue
      if (/int|numeric|decimal|double|float|real|serial/i.test(c.dataType)) set.add(c.name)
    }
    return set
  }, [columns])

  const display = (rowIndex: number, col: string): unknown => {
    const overridden = dirty[rowIndex]?.[col]
    return overridden !== undefined ? overridden : rows[rowIndex]?.[col]
  }

  const copyCell = async (rowIndex: number, col: string): Promise<void> => {
    const v = display(rowIndex, col)
    await navigator.clipboard.writeText(v === null || v === undefined ? '' : String(v))
    setCopiedCell(`${rowIndex}:${col}`)
    setTimeout(() => setCopiedCell(null), 1200)
  }

  return (
    <div className="grid-scroll">
      <table className="grid">
        <thead>
          <tr>
            <th className="rownum">#</th>
            {columns.map((c) => {
              const sorted = orderBy === c.name
              return (
                <th
                  key={c.name}
                  className={onSort ? 'sortable' : ''}
                  onClick={() => {
                    if (!onSort) return
                    onSort(c.name, sorted && orderDir === 'asc' ? 'desc' : 'asc')
                  }}
                  title={c.dataType ? `${c.name} · ${c.dataType}` : c.name}
                >
                  <span className="th-inner">
                    {c.isPrimaryKey && <KeyRound size={10} className="pk-badge" />}
                    {c.name}
                    {sorted &&
                      (orderDir === 'asc' ? (
                        <ArrowUp size={11} className="sort-ind" />
                      ) : (
                        <ArrowDown size={11} className="sort-ind" />
                      ))}
                  </span>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((_, ri) => (
            <tr
              key={ri}
              className={selectedRow === ri ? 'selected' : ''}
              onClick={() => onSelectRow?.(ri)}
              onDoubleClick={() => onRowDoubleClick?.(ri)}
            >
              <td className="rownum">{rowOffset + ri + 1}</td>
              {columns.map((c) => {
                const isEditing = editing?.row === ri && editing?.col === c.name
                const value = display(ri, c.name)
                const isDirty = dirty[ri]?.[c.name] !== undefined
                return (
                  <td
                    key={c.name}
                    className={[
                      value === null ? 'null-cell' : '',
                      editable ? 'editable' : '',
                      isDirty ? 'dirty' : '',
                      numericCols.has(c.name) && value !== null ? 'num' : ''
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    title={isDirty ? `原值：${fmt(rows[ri]?.[c.name])}` : fmt(value)}
                    onDoubleClick={(e) => {
                      if (!editable || !isDirty) e.stopPropagation()
                      if (editable) {
                        e.stopPropagation()
                        setEditing({ row: ri, col: c.name })
                      }
                    }}
                  >
                    {isEditing ? (
                      <CellEditor
                        initial={value}
                        onCommit={(v) => {
                          onEdit?.(ri, c.name, v)
                          setEditing(null)
                        }}
                        onCancel={() => setEditing(null)}
                      />
                    ) : (
                      <span
                        onContextMenu={(e) => {
                          e.preventDefault()
                          void copyCell(ri, c.name)
                        }}
                      >
                        {value === null ? 'NULL' : fmt(value)}
                        {copiedCell === `${ri}:${c.name}` && (
                          <Check size={10} style={{ marginLeft: 5, color: 'var(--ok)' }} />
                        )}
                      </span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <div className="result-empty">没有数据</div>}
    </div>
  )
}

function CellEditor({
  initial,
  onCommit,
  onCancel
}: {
  initial: unknown
  onCommit: (v: unknown) => void
  onCancel: () => void
}): React.JSX.Element {
  const [text, setText] = useState(initial === null ? '' : String(initial))
  const ref = useRef<HTMLInputElement>(null)

  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])

  const commit = (): void => {
    if (text === '') onCommit(null)
    else if (initial !== null && String(initial) === text) onCancel()
    else onCommit(text)
  }

  return (
    <input
      ref={ref}
      className="cell-editor"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') onCancel()
        e.stopPropagation()
      }}
      onClick={(e) => e.stopPropagation()}
    />
  )
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

export function Pagination({
  offset,
  limit,
  total,
  onChange
}: {
  offset: number
  limit: number
  total: number
  onChange: (offset: number) => void
}): React.JSX.Element {
  const page = Math.floor(offset / limit) + 1
  const pages = Math.max(1, Math.ceil(total / limit))
  return (
    <>
      <span className="muted">
        {total} 行 · 第 {page}/{pages} 页
      </span>
      <button
        className="icon-btn xs"
        disabled={offset === 0}
        onClick={() => onChange(Math.max(0, offset - limit))}
        title="上一页"
      >
        <ChevronLeft size={13} />
      </button>
      <button
        className="icon-btn xs"
        disabled={offset + limit >= total}
        onClick={() => onChange(offset + limit)}
        title="下一页"
      >
        <ChevronRight size={13} />
      </button>
    </>
  )
}

export function exportRows(
  columns: string[],
  rows: Array<Record<string, unknown>>,
  format: 'csv' | 'json'
): string {
  if (format === 'json') return JSON.stringify(rows, null, 2)
  const esc = (v: unknown): string => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [columns.map(esc).join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join(
    '\r\n'
  )
}

