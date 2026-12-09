import React, { useState } from 'react'
import { Loader2, RefreshCw, Save, Undo2, Filter, KeyRound, AlertCircle, Columns3, X } from 'lucide-react'
import { useStore, type DataTab } from '../lib/store'
import { DataGrid, Pagination, exportRows } from './DataGrid'
import { formatDuration } from './ui'

export function TableDataView({ tab }: { tab: DataTab }): React.JSX.Element {
  const { loadTableData, editCell, commitEdits, showToast, setOnlyColumn } = useStore()
  const [filter, setFilter] = useState(tab.filter)
  const [selectedRow, setSelectedRow] = useState<number | null>(null)

  const dirtyCount = Object.keys(tab.dirty).length
  // 侧栏点了某个字段时只显示那一列（列不存在就退回全部）
  const allColumns = tab.data?.columns ?? []
  const only = tab.onlyColumn && allColumns.some((c) => c.name === tab.onlyColumn) ? tab.onlyColumn : null
  const shownColumns = only ? allColumns.filter((c) => c.name === only) : allColumns

  const applyFilter = (): void => {
    void loadTableData(tab.id, { filter, offset: 0 })
  }

  return (
    <div className={`grid-wrap ${only ? 'only-col' : ''}`}>
      <div className="editor-actions">
        <button
          className="btn sm"
          onClick={() => void loadTableData(tab.id)}
          disabled={tab.loading}
          title="刷新"
        >
          <RefreshCw size={12} className={tab.loading ? 'spin' : ''} />
          刷新
        </button>
        {dirtyCount > 0 && (
          <>
            <button className="btn primary sm" onClick={() => void commitEdits(tab.id)}>
              <Save size={12} />
              提交 {dirtyCount} 行
            </button>
            <button className="btn ghost sm" onClick={() => void loadTableData(tab.id)}>
              <Undo2 size={12} />
              撤销
            </button>
          </>
        )}
        <div className="spacer" />
        {tab.data && (
          <span className="action-meta">
            {tab.data.primaryKeys.length > 0 ? (
              <span className="dim" title={tab.data.primaryKeys.join(', ')}>
                <KeyRound size={10} style={{ verticalAlign: -1 }} /> {tab.data.primaryKeys.join(', ')}
              </span>
            ) : (
              <span className="bad">无主键（只读）</span>
            )}
          </span>
        )}
      </div>

      <div className="grid-toolbar">
        <Filter size={12} />
        <input
          placeholder="WHERE 条件，如 status = 'paid'"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && applyFilter()}
          style={{ height: 24, width: 320, fontSize: 12, fontFamily: 'var(--mono)' }}
        />
        <button className="btn xs" onClick={applyFilter}>
          应用
        </button>
        {only && (
          <span className="only-col-chip" title="在侧栏点字段可切换；点 × 显示全部列">
            <Columns3 size={11} />
            只看 <b>{only}</b>
            <button className="icon-btn xs" onClick={() => setOnlyColumn(tab.id, null)} title="显示全部列">
              <X size={11} />
            </button>
          </span>
        )}
        <div className="spacer" />
        {tab.data && (
          <span className="dim">
            共 {tab.data.total} 行 · 用时 {formatDuration(tab.data.durationMs)}
          </span>
        )}
      </div>

      {tab.error && (
        <div className="error-box">
          <AlertCircle size={14} style={{ flex: '0 0 auto' }} />
          <pre>{tab.error}</pre>
        </div>
      )}

      {tab.loading && !tab.data && (
        <div className="result-empty">
          <Loader2 size={18} className="spin" /> 正在加载…
        </div>
      )}

      {tab.data && !tab.error && (
        <>
          <DataGrid
            columns={shownColumns.map((c) => ({
              name: c.name,
              dataType: c.dataType,
              isPrimaryKey: tab.data!.primaryKeys.includes(c.name),
              sortable: true
            }))}
            rows={tab.data.rows}
            rowOffset={tab.offset}
            orderBy={tab.orderBy}
            orderDir={tab.orderDir}
            onSort={(column, dir) => {
              void loadTableData(tab.id, { orderBy: column, orderDir: dir, offset: 0 })
            }}
            editable={tab.data.primaryKeys.length > 0}
            dirty={tab.dirty}
            onEdit={(ri, col, v) => editCell(tab.id, ri, col, v)}
            selectedRow={selectedRow}
            onSelectRow={setSelectedRow}
          />
          <div className="grid-foot">
            <Pagination
              offset={tab.offset}
              limit={tab.limit}
              total={tab.data.total}
              onChange={(offset) => void loadTableData(tab.id, { offset })}
            />
            <div className="spacer" />
            <select
              value={tab.limit}
              onChange={(e) => void loadTableData(tab.id, { limit: Number(e.target.value), offset: 0 })}
              style={{ height: 24, fontSize: 11.5, padding: '0 6px' }}
            >
              {[50, 100, 200, 500, 1000].map((n) => (
                <option key={n} value={n}>
                  每页 {n}
                </option>
              ))}
            </select>
            <button
              className="btn xs"
              onClick={() => {
                const content = exportRows(
                  tab.data!.columns.map((c) => c.name),
                  tab.data!.rows,
                  'csv'
                )
                void window.api.dialog.saveExport(`${tab.table}-${Date.now()}.csv`, content)
              }}
              title="导出当前页"
            >
              导出
            </button>
            {selectedRow !== null && tab.data.rows[selectedRow] && (
              <button
                className="btn xs"
                onClick={async () => {
                  const row = tab.data!.rows[selectedRow]
                  const set = Object.entries(row)
                    .map(([k, v]) => `${k} = ${v === null ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`}`)
                    .join('\n  AND ')
                  await navigator.clipboard.writeText(` WHERE ${set}`)
                  showToast('已复制 WHERE 条件', 'ok')
                }}
              >
                复制 WHERE
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
