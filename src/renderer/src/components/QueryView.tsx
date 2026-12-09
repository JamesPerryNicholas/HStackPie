import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Play,
  Square,
  Wand2,
  AlertCircle,
  Copy,
  Download,
  Check,
  CheckCircle2,
  Database,
  Table2,
  Eye,
  History,
  ChevronRight,
  Sparkles,
  BarChart3
} from 'lucide-react'
import { format as formatSql } from 'sql-formatter'
import { activeQueryTab, dbTypeOf, useStore } from '../lib/store'
import { DataGrid, exportRows } from './DataGrid'
import { SqlEditor, type SqlEditorHandle } from './SqlEditor'
import { ChartView, recommendChart } from './Charts'
import { BorderBeam, ThinkingDots } from './Effects'
import { formatDuration } from './ui'

export function QueryView(): React.JSX.Element {
  const tab = useStore(activeQueryTab)
  const {
    connections,
    activeConnectionId,
    settings,
    updateTabSql,
    runQuery,
    cancelQuery,
    setActiveSet,
    setAiOpen,
    showToast
  } = useStore()

  const dbType = dbTypeOf(connections, activeConnectionId)
  const fontSize = settings?.fontSize ?? 13
  const [editorHeight, setEditorHeight] = useState(190)
  // SQL 编辑器默认收起：主流程是自然语言提问，手写 SQL 作为高级模式保留
  const [sqlOpen, setSqlOpen] = useState(false)
  const [resultMode, setResultMode] = useState<'table' | 'chart'>('table')
  const chartPossible = useMemo(() => {
    const set = tab?.result?.sets[tab.activeSet]
    return set ? recommendChart(set.rows, set.columns) !== null : false
  }, [tab])
  const [copied, setCopied] = useState(false)
  const editorRef = useRef<SqlEditorHandle>(null)

  const doFormat = useCallback(() => {
    if (!tab) return
    try {
      const formatted = formatSql(tab.sql || 'SELECT 1', {
        language: dbType === 'postgres' ? 'postgresql' : dbType === 'sqlite' ? 'sqlite' : 'mysql',
        keywordCase: 'upper',
        linesBetweenQueries: 1
      })
      updateTabSql(tab.id, formatted.trim())
    } catch {
      showToast('无法格式化：SQL 语法可能有误', 'error')
    }
  }, [tab, dbType, updateTabSql, showToast])

  const handleRun = useCallback(
    (sqlOverride?: string) => {
      if (!tab) return
      void runQuery(tab.id, sqlOverride)
    },
    [tab, runQuery]
  )

  const runSelectedOrAll = useCallback(() => {
    const selected = editorRef.current?.getSelection() ?? ''
    handleRun(selected || undefined)
  }, [handleRun])

  const copyResult = async (): Promise<void> => {
    const set = tab?.result?.sets[tab.activeSet]
    if (!set) return
    const text = exportRows(set.columns, set.rows, 'csv')
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }

  const exportResult = async (): Promise<void> => {
    const set = tab?.result?.sets[tab.activeSet]
    if (!set) return
    const content = exportRows(set.columns, set.rows, 'csv')
    await window.api.dialog.saveExport(`result-${Date.now()}.csv`, content)
  }

  if (!tab) return <div className="result-empty">没有查询窗口</div>

  const currentSet = tab.result?.sets[tab.activeSet]

  return (
    <div className="query-view" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      {tab.running && <BorderBeam active color="var(--accent-hi)" durationMs={2600} radius={0} />}
      {sqlOpen && (
        <>
          <div style={{ height: editorHeight, flex: '0 0 auto', display: 'flex' }}>
            <SqlEditor
              ref={editorRef}
              value={tab.sql}
              dbType={dbType}
              fontSize={fontSize}
              onChange={(v) => updateTabSql(tab.id, v)}
              onRun={handleRun}
              onFormat={doFormat}
            />
          </div>
          <ResizeHandle onResize={(dy) => setEditorHeight((h) => Math.max(90, h + dy))} />
        </>
      )}

      <div className="editor-actions">
        <button
          className="btn ghost sm"
          onClick={() => setSqlOpen(!sqlOpen)}
          title={sqlOpen ? '收起 SQL 编辑器' : '展开 SQL 编辑器，手写或微调语句'}
        >
          <ChevronRight size={12} className={`chev-inline ${sqlOpen ? 'open' : ''}`} />
          SQL
        </button>

        {sqlOpen ? (
          tab.running ? (
            <button className="btn danger sm" onClick={() => void cancelQuery(tab.id)}>
              <Square size={12} fill="currentColor" />
              取消
            </button>
          ) : (
            <button
              className="btn primary sm"
              onClick={runSelectedOrAll}
              disabled={!tab.sql.trim() || !activeConnectionId}
              title="运行选中内容，或全部 (Ctrl+Enter)"
            >
              <Play size={12} fill="currentColor" />
              运行
              <span className="kbd" style={{ background: 'rgba(0,0,0,.22)' }}>
                Ctrl+↵
              </span>
            </button>
          )
        ) : (
          <button
            className="btn primary sm"
            onClick={() => setAiOpen(true)}
            disabled={!activeConnectionId}
            title="用中文描述你想查什么 (Shift+Ctrl+I)"
          >
            <Sparkles size={12} />
            提问
          </button>
        )}

        {sqlOpen && (
          <button className="btn ghost sm" onClick={doFormat} title="格式化 (Shift+Ctrl+F)">
            <Wand2 size={12} />
            格式化
          </button>
        )}
        {!sqlOpen && (
          <button
            className="btn ghost sm"
            onClick={() => setAiOpen(true)}
            title="用 AI 写或优化 SQL"
          >
            AI 助手
          </button>
        )}

        <div className="action-meta" style={{ marginLeft: 6 }}>
          {tab.result && (
            <span>
              耗时 <b style={{ color: 'var(--fg-muted)' }}>{formatDuration(tab.result.durationMs)}</b>
            </span>
          )}
          {currentSet && (
            <span>
              {currentSet.statementType === 'select'
                ? `${currentSet.rowCount} 行`
                : `影响 ${currentSet.affectedRows ?? 0} 行`}
            </span>
          )}
          {sqlOpen && <span>{tab.sql.trim() ? `${tab.sql.split('\n').length} 行` : ''}</span>}
        </div>

        <div className="spacer" />

        {currentSet && currentSet.rows.length > 0 && (
          <>
            <button className="icon-btn" title="复制结果为 CSV" onClick={() => void copyResult()}>
              {copied ? <Check size={13} color="var(--ok)" /> : <Copy size={13} />}
            </button>
            <button className="icon-btn" title="导出" onClick={() => void exportResult()}>
              <Download size={13} />
            </button>
          </>
        )}
      </div>

      <div className="result-area">
        {tab.error && (
          <div className="error-box">
            <AlertCircle size={14} style={{ flex: '0 0 auto', marginTop: 1 }} />
            <pre>{tab.error}</pre>
          </div>
        )}

        {!tab.error && tab.result && tab.result.sets.length > 1 && (
          <div className="set-tabs">
            {tab.result.sets.map((s, i) => (
              <button
                key={i}
                className={`set-tab ${i === tab.activeSet ? 'active' : ''}`}
                onClick={() => setActiveSet(tab.id, i)}
              >
                <span
                  className={`dot ${
                    s.statementType === 'select'
                      ? 'sel'
                      : s.statementType === 'mutate'
                        ? 'mut'
                        : 'ddl'
                  }`}
                />
                结果 {i + 1}
                <span className="dim" style={{ fontSize: 10 }}>
                  {s.statementType === 'select' ? `${s.rowCount} 行` : '已执行'}
                </span>
              </button>
            ))}
          </div>
        )}

        {!tab.error && currentSet && (
          currentSet.columns.length > 0 ? (
            <div className="grid-wrap">
              <div className="result-switch">
                <div className="seg">
                  <button
                    className={`seg-btn ${resultMode === 'table' ? 'on' : ''}`}
                    onClick={() => setResultMode('table')}
                  >
                    <Table2 size={11} />
                    表格
                  </button>
                  <button
                    className={`seg-btn ${resultMode === 'chart' ? 'on' : ''}`}
                    onClick={() => setResultMode('chart')}
                    disabled={!chartPossible}
                    title={chartPossible ? '用图表查看结果' : '结果里没有可绘制的数值列'}
                  >
                    <BarChart3 size={11} />
                    图表
                  </button>
                </div>
                <div className="spacer" />
                {resultMode === 'chart' && (
                  <button
                    className="btn ghost xs"
                    onClick={() => setAiOpen(true)}
                    title="让智能体解读这张图"
                  >
                    <Sparkles size={11} />
                    让智能体解读
                  </button>
                )}
              </div>

              {resultMode === 'chart' ? (
                <ChartView rows={currentSet.rows} columns={currentSet.columns} />
              ) : (
                <DataGrid
                  columns={currentSet.columns.map((c) => ({ name: c, dataType: undefined }))}
                  rows={currentSet.rows}
                />
              )}
              <div className="grid-foot">
                <span>
                  {currentSet.rowCount} 行 · {currentSet.columns.length} 列
                </span>
                <div className="spacer" />
                <span className="dim">{currentSet.durationMs} ms</span>
              </div>
            </div>
          ) : (
            <div className="result-empty">
              {currentSet.message || '执行成功，没有返回行'}
              {currentSet.affectedRows !== undefined && `\n影响 ${currentSet.affectedRows} 行`}
            </div>
          )
        )}

        {!tab.error && !tab.result && !tab.running && <QueryEmptyState />}
        {tab.running && (
          <div className="result-empty">
            <ThinkingDots label="正在执行…" tone="accent" />
          </div>
        )}
      </div>
    </div>
  )
}

function QueryEmptyState(): React.JSX.Element {
  const {
    activeConnectionId,
    connections,
    tables,
    history,
    openTable,
    newQuery,
    showToast
  } = useStore()
  const activeConnection = connections.find((c) => c.id === activeConnectionId) ?? null

  if (!activeConnectionId) {
    return (
      <div className="result-empty">
        <div className="empty-icon">
          <Database size={20} />
        </div>
        <div className="empty-title">还没有选择连接</div>
        <div className="dim" style={{ fontSize: 12 }}>
          从左侧选一个数据库连接，或新建一个
        </div>
      </div>
    )
  }

  const recent = history
    .filter((h) => h.connectionId === activeConnectionId && h.success)
    .slice(0, 5)
  const quickTables = tables.slice(0, 8)

  return (
    <div className="query-home">
      <div className="qh-head">
        <div className="qh-title">
          <CheckCircle2 size={15} color="var(--ok)" />
          准备就绪
          <span className="qh-conn">
            {activeConnection?.name ?? '当前连接'}
            {activeConnection && <span className={`tag ${activeConnection.type}`}>{activeConnection.type}</span>}
          </span>
        </div>
        <div className="qh-hint">
          按 <kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">Enter</kbd> 运行，选中部分语句则只运行选中内容
        </div>
      </div>

      <div className="qh-grid">
        <section className="qh-card">
          <div className="qh-card-head">
            <History size={12} />
            最近查询
            {recent.length > 0 && <span className="qh-count">{recent.length}</span>}
          </div>
          {recent.length === 0 ? (
            <div className="qh-none">这个连接还没有执行过查询</div>
          ) : (
            <div className="qh-list">
              {recent.map((h) => (
                <button
                  key={h.id}
                  className="qh-item"
                  onClick={() => newQuery(h.sql, '历史查询')}
                  title="在新标签中打开这条查询"
                >
                  <span className="qh-sql mono">
                    {h.sql.replace(/\s+/g, ' ').trim().slice(0, 120) || '（空语句）'}
                  </span>
                  <span className="qh-meta">
                    {h.durationMs} ms · {h.rowCount} 行
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="qh-card">
          <div className="qh-card-head">
            <Table2 size={12} />
            表
            {tables.length > 0 && <span className="qh-count">{tables.length}</span>}
          </div>
          {quickTables.length === 0 ? (
            <div className="qh-none">这个库没有表</div>
          ) : (
            <>
              <div className="qh-table-grid">
                {quickTables.map((t) => (
                  <button
                    key={`${t.schema ?? ''}.${t.name}`}
                    className="qh-table"
                    onClick={() => void openTable(t.name, t.schema)}
                    title={`浏览 ${t.name} 的数据`}
                  >
                    {t.type === 'view' ? (
                      <Eye size={11} color="var(--violet)" />
                    ) : (
                      <Table2 size={11} color="var(--fg-dim)" />
                    )}
                    <span className="qh-table-name">{t.name}</span>
                  </button>
                ))}
              </div>
              <div className="qh-table-fill" />
            </>
          )}
          {tables.length > quickTables.length && (
            <button
              className="qh-more"
              onClick={() => showToast(`共 ${tables.length} 张表，用 Ctrl+K 搜索`, 'info')}
            >
              还有 {tables.length - quickTables.length} 张表，Ctrl+K 搜索
            </button>
          )}
          {tables.length > 0 && (
            <div className="qh-tip">
              单击左侧表名展开字段（含注释），双击表名直接浏览数据。
            </div>
          )}
        </section>
      </div>

      <div className="qh-shortcuts">
        <span>
          <kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">K</kbd> 搜索表
        </span>
        <span>
          <kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">T</kbd> 新建查询
        </span>
        <span>
          <kbd className="kbd">Shift</kbd> + <kbd className="kbd">Ctrl</kbd> +{' '}
          <kbd className="kbd">I</kbd> 问智能体
        </span>
      </div>
    </div>
  )
}

function ResizeHandle({ onResize }: { onResize: (dy: number) => void }): React.JSX.Element {
  const dragging = useRef<{ y: number } | null>(null)

  useEffect(() => {
    const onMove = (e: MouseEvent): void => {
      if (!dragging.current) return
      onResize(e.clientY - dragging.current.y)
      dragging.current.y = e.clientY
    }
    const onUp = (): void => {
      dragging.current = null
      document.body.style.cursor = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [onResize])

  return (
    <div
      className="resize-handle"
      onMouseDown={(e) => {
        dragging.current = { y: e.clientY }
        document.body.style.cursor = 'row-resize'
      }}
    />
  )
}

