import React, { useEffect, useMemo, useState } from 'react'
import {
  ChevronRight,
  Table2,
  Eye,
  Loader2,
  Search,
  MoreHorizontal,
  RefreshCw,
  Plus,
  Database,
  Server as ServerIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings as SettingsIcon,
  Sparkles,
  History,
  Trash2,
  Terminal as TerminalIcon,
  Plug,
  Play,
  Copy
} from 'lucide-react'
import { useStore } from '../lib/store'
import type { DatabaseConnectionConfig, SchemaTable, TableColumn } from '../../../shared/types'
import { ContextMenu, dbColor, MenuPosition } from './ui'

type Pane = 'db' | 'server'

export function Sidebar({
  onNewConnection,
  onNewServer,
  onEditConnection,
  onEditServer,
  onOpenSettings
}: {
  onNewConnection: () => void
  onNewServer: () => void
  onEditConnection: (conn: DatabaseConnectionConfig) => void
  onEditServer: (serverId: string) => void
  onOpenSettings: () => void
}): React.JSX.Element {
  const {
    servers,
    connections,
    activeConnectionId,
    activeServerId,
    serverOnline,
    centerView,
    selectConnection,
    selectServer,
    sidebarCollapsed,
    toggleSidebar,
    aiOpen,
    setAiOpen,
    historyOpen,
    setHistoryOpen,
    refreshConnections,
    refreshTables,
    setCommandOpen,
    showToast
  } = useStore()

  const [pane, setPane] = useState<Pane>('db')
  const [menu, setMenu] = useState<{ pos: MenuPosition; kind: 'conn' | 'server'; id: string } | null>(
    null
  )

  // 维度切换同时改变中心视图，避免侧栏与主区不一致
  const gotoPane = (next: Pane): void => {
    setPane(next)
    if (next === 'server') {
      const target = activeServerId ?? servers[0]?.id
      if (target) void selectServer(target)
    } else if (centerView === 'server') {
      void selectConnection(activeConnectionId ?? connections[0]?.id ?? null)
    }
  }

  // 中心视图变化时同步侧栏维度
  useEffect(() => {
    if (centerView === 'server') setPane('server')
    else if (centerView === 'query' || centerView === 'data') setPane('db')
  }, [centerView])

  const openMenu = (e: React.MouseEvent, kind: 'conn' | 'server', id: string): void => {
    e.stopPropagation()
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setMenu({ pos: { x: rect.right - 4, y: rect.bottom + 2 }, kind, id })
  }

  if (sidebarCollapsed) {
    return (
      <aside className="sidebar collapsed">
        <div className="sidebar-head">
          <span className="brand-mark">
            <Database size={13} color="#fff" strokeWidth={2.4} />
          </span>
        </div>
        <div className="rail">
          <button className="icon-btn" onClick={toggleSidebar} title="展开侧边栏">
            <PanelLeftOpen size={15} />
          </button>
          <button className="icon-btn" onClick={() => setCommandOpen(true)} title="快速搜索">
            <Search size={15} />
          </button>
          <button
            className={`icon-btn ${centerView !== 'server' ? 'active' : ''}`}
            onClick={() => gotoPane('db')}
            title="数据库"
          >
            <Database size={15} />
          </button>
          <button
            className={`icon-btn ${centerView === 'server' ? 'active' : ''}`}
            onClick={() => gotoPane('server')}
            title="服务器"
          >
            <ServerIcon size={15} />
          </button>
          <div className="spacer" />
          <button className="icon-btn" onClick={() => setAiOpen(!aiOpen)} title="智能体">
            <Sparkles size={15} color={aiOpen ? 'var(--violet)' : undefined} />
          </button>
        </div>
      </aside>
    )
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <div className="brand">
          <span className="brand-mark">
            <Database size={13} color="#fff" strokeWidth={2.4} />
          </span>
          <span>HStackPie</span>
        </div>
        <div className="sidebar-head-actions">
          <button className="icon-btn" onClick={toggleSidebar} title="折叠侧边栏 (Ctrl+B)">
            <PanelLeftClose size={15} />
          </button>
        </div>
      </div>

      <div className="seg-nav">
        <button className={pane === 'db' ? 'on' : ''} onClick={() => gotoPane('db')}>
          <Database size={12} />
          数据库
          <span className="seg-count">{connections.length}</span>
        </button>
        <button className={pane === 'server' ? 'on' : ''} onClick={() => gotoPane('server')}>
          <ServerIcon size={12} />
          服务器
          <span className="seg-count">{servers.length}</span>
        </button>
      </div>

      {pane === 'db' ? (
        <>
          <div className="panel-label">
            <span>连接</span>
            <div className="label-actions">
              <button className="icon-btn xs" onClick={() => setCommandOpen(true)} title="搜索 (Ctrl+K)">
                <Search size={13} />
              </button>
              <button className="icon-btn xs" onClick={onNewConnection} title="新建数据库连接">
                <Plus size={14} />
              </button>
            </div>
          </div>
          <div className="conn-list">
            {connections.length === 0 && (
              <div className="empty-hint">
                还没有连接。
                <br />
                <button className="link" onClick={onNewConnection}>
                  新建一个连接
                </button>
              </div>
            )}
            {connections.map((c) => {
              const isActive = c.id === activeConnectionId && centerView !== 'server'
              const server = c.serverId ? servers.find((s) => s.id === c.serverId) : undefined
              return (
                <div
                  key={c.id}
                  className={`conn-item ${isActive ? 'active' : ''}`}
                  onClick={() => void selectConnection(c.id)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ pos: { x: e.clientX, y: e.clientY }, kind: 'conn', id: c.id })
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && void selectConnection(c.id)}
                >
                  <span className="conn-dot" style={{ background: dbColor(c.id, c.color) }} />
                  <div className="conn-main">
                    <div className="conn-name">{c.name}</div>
                    <div className="conn-sub">
                      <span className={`tag ${c.type}`}>{c.type}</span>
                      <span>{server ? server.name : '直连'}</span>
                    </div>
                  </div>
                  <button
                    className="icon-btn xs conn-more"
                    onClick={(e) => openMenu(e, 'conn', c.id)}
                    title="更多"
                  >
                    <MoreHorizontal size={14} />
                  </button>
                </div>
              )
            })}
          </div>
          <SchemaSection />
        </>
      ) : (
        <>
          <div className="panel-label">
            <span>SSH 服务器</span>
            <div className="label-actions">
              <button className="icon-btn xs" onClick={onNewServer} title="新建服务器">
                <Plus size={14} />
              </button>
            </div>
          </div>
          <div className="server-list">
            {servers.length === 0 && (
              <div className="empty-hint">
                还没有服务器。
                <br />
                <button className="link" onClick={onNewServer}>
                  添加一台
                </button>
              </div>
            )}
            {servers.map((s) => {
              const isActive = centerView === 'server' && activeServerId === s.id
              const online = serverOnline[s.id]
              const linked = connections.filter((c) => c.serverId === s.id)
              return (
                <div
                  key={s.id}
                  className={`server-card ${isActive ? 'active' : ''}`}
                  onClick={() => void selectServer(s.id)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ pos: { x: e.clientX, y: e.clientY }, kind: 'server', id: s.id })
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && void selectServer(s.id)}
                >
                  <div className="server-card-top">
                    <span
                      className={`status-dot ${online === true ? 'on' : online === false ? 'off' : 'idle'}`}
                      title={
                        online === true ? '在线' : online === false ? '连接失败' : '未探测'
                      }
                    />
                    <span className="server-name">{s.name}</span>
                    <button
                      className="icon-btn xs conn-more"
                      onClick={(e) => openMenu(e, 'server', s.id)}
                      title="更多"
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </div>
                  <div className="server-addr mono">
                    {s.username}@{s.host}:{s.port}
                  </div>
                  {linked.length > 0 && (
                    <div className="server-linked">
                      {linked.map((c) => (
                        <span key={c.id} className="linked-chip">
                          <Database size={9} />
                          {c.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}

      <div className="sidebar-foot">
        <button className="foot-btn" onClick={onOpenSettings} title="设置">
          <SettingsIcon size={14} />
        </button>
        <button
          className={`foot-btn ${historyOpen ? 'on' : ''}`}
          onClick={() => setHistoryOpen(!historyOpen)}
          title="查询历史 (Shift+Ctrl+H)"
        >
          <History size={14} />
          历史
        </button>
        <button
          className={`foot-btn ${aiOpen ? 'on' : ''}`}
          onClick={() => setAiOpen(!aiOpen)}
          style={{ marginLeft: 'auto' }}
          title="Claude 智能体 (Shift+Ctrl+I)"
        >
          <Sparkles size={14} />
          智能体
        </button>
      </div>

      {menu && menu.kind === 'conn' && (
        <ContextMenu pos={menu.pos} onClose={() => setMenu(null)}>
          <button
            className="menu-item"
            onClick={() => {
              const conn = connections.find((c) => c.id === menu.id)
              setMenu(null)
              if (conn) onEditConnection(conn)
            }}
          >
            <SettingsIcon size={13} /> 编辑连接
          </button>
          <button
            className="menu-item"
            onClick={async () => {
              setMenu(null)
              try {
                const r = await window.api.connections.test(menu.id)
                showToast(r.ok ? `连接正常 · ${r.serverVersion ?? ''}` : r.message, r.ok ? 'ok' : 'error')
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err), 'error')
              }
            }}
          >
            <Play size={13} /> 测试连接
          </button>
          <button
            className="menu-item"
            onClick={() => {
              setMenu(null)
              void refreshTables()
            }}
          >
            <RefreshCw size={13} /> 刷新表结构
          </button>
          <div className="menu-sep" />
          <button
            className="menu-item danger"
            onClick={async () => {
              setMenu(null)
              await window.api.connections.remove(menu.id)
              await refreshConnections()
              showToast('已删除连接', 'info')
            }}
          >
            <Trash2 size={13} /> 删除连接
          </button>
        </ContextMenu>
      )}

      {menu && menu.kind === 'server' && (
        <ContextMenu pos={menu.pos} onClose={() => setMenu(null)}>
          <button
            className="menu-item"
            onClick={() => {
              setMenu(null)
              void selectServer(menu.id)
            }}
          >
            <TerminalIcon size={13} /> 打开控制台
          </button>
          <button
            className="menu-item"
            onClick={() => {
              setMenu(null)
              onEditServer(menu.id)
            }}
          >
            <SettingsIcon size={13} /> 编辑服务器
          </button>
          <button
            className="menu-item"
            onClick={async () => {
              setMenu(null)
              try {
                const started = Date.now()
                await window.api.server.connect(menu.id)
                await useStore.getState().refreshServerStatus()
                showToast(`连接成功 · ${Date.now() - started} ms`, 'ok')
              } catch (err) {
                showToast(err instanceof Error ? err.message : String(err), 'error')
              }
            }}
          >
            <Plug size={13} /> 测试连接
          </button>
          <button
            className="menu-item"
            onClick={async () => {
              setMenu(null)
              await window.api.server.disconnect(menu.id).catch(() => undefined)
              await useStore.getState().refreshServerStatus()
              showToast('已断开服务器连接', 'info')
            }}
          >
            <Plug size={13} /> 断开连接
          </button>
          <div className="menu-sep" />
          <button
            className="menu-item danger"
            onClick={async () => {
              setMenu(null)
              await window.api.servers.remove(menu.id)
              await refreshConnections()
              showToast('已删除服务器', 'info')
            }}
          >
            <Trash2 size={13} /> 删除服务器
          </button>
        </ContextMenu>
      )}
    </aside>
  )
}

/** 建表时字符集不对，中文注释会在库里被存成 '?'，这种注释已无法还原 */
const isBrokenComment = (s?: string | null): boolean => Boolean(s && /\?{2,}/.test(s))

/** 点开字段后显示的详情 */
function ColumnDetail({ c, table }: { c: TableColumn; table: string }): React.JSX.Element {
  const broken = isBrokenComment(c.comment)
  const copy = (text: string, label: string): void => {
    void navigator.clipboard.writeText(text)
    useStore.getState().showToast(`已复制${label}`, 'ok')
  }
  const rows: Array<[string, React.ReactNode]> = [
    ['类型', <code key="t">{c.dataType}</code>],
    [
      '约束',
      [c.isPrimaryKey ? '主键' : '', c.autoIncrement ? '自增' : '', c.nullable ? '可为空' : '不可为空']
        .filter(Boolean)
        .join(' · ')
    ],
    [
      '默认值',
      c.defaultValue == null || c.defaultValue === '' ? (
        <span className="muted">无</span>
      ) : (
        <code key="d">{c.defaultValue}</code>
      )
    ],
    [
      '注释',
      !c.comment ? (
        <span className="muted">无</span>
      ) : broken ? (
        <span className="col-detail-warn">
          {c.comment}
          <br />
          数据库里存的就是问号：建表时字符集不对，中文已丢失，需在库里重新写注释
        </span>
      ) : (
        c.comment
      )
    ]
  ]
  return (
    <div className="col-detail">
      {rows.map(([k, v]) => (
        <div key={k} className="col-detail-row">
          <span className="col-detail-key">{k}</span>
          <span className="col-detail-val">{v}</span>
        </div>
      ))}
      <div className="col-detail-actions">
        <button className="btn sm ghost" onClick={() => copy(c.name, '字段名')}>
          <Copy size={11} /> 复制字段名
        </button>
        <button className="btn sm ghost" onClick={() => copy(`${table}.${c.name}`, '表.字段')}>
          <Copy size={11} /> 复制 表.字段
        </button>
      </div>
    </div>
  )
}

function SchemaSection(): React.JSX.Element {
  const { tables, loadingTables, tableError, activeConnectionId, openTable, refreshTables } =
    useStore()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [colCache, setColCache] = useState<Record<string, TableColumn[]>>({})
  const [loadingCol, setLoadingCol] = useState<string | null>(null)
  const [pickedCol, setPickedCol] = useState<string | null>(null)

  useEffect(() => {
    setExpanded({})
    setColCache({})
    setPickedCol(null)
    setQuery('')
  }, [activeConnectionId])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return tables
    return tables.filter((t) => t.name.toLowerCase().includes(q))
  }, [tables, query])

  const toggle = async (t: SchemaTable): Promise<void> => {
    const key = `${t.schema ?? ''}.${t.name}`
    const next = !expanded[key]
    setExpanded((s) => ({ ...s, [key]: next }))
    if (next && !colCache[key] && activeConnectionId) {
      setLoadingCol(key)
      try {
        const cols = await window.api.db.describe(activeConnectionId, t.name, t.schema)
        setColCache((s) => ({ ...s, [key]: cols }))
      } catch {
        setColCache((s) => ({ ...s, [key]: [] }))
      } finally {
        setLoadingCol(null)
      }
    }
  }

  return (
    <div className="schema-section">
      <div className="panel-label">
        <span>表结构</span>
        <span className="count">{tables.length}</span>
        <div className="label-actions">
          <button className="icon-btn xs" onClick={() => void refreshTables()} title="刷新">
            <RefreshCw size={12} className={loadingTables ? 'spin' : ''} />
          </button>
        </div>
      </div>
      <div className="schema-toolbar">
        <div className="schema-search-wrap">
          <Search size={13} />
          <input
            className="schema-search"
            placeholder="搜索表…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      <div className="schema-list">
        {tableError && (
          <div className="empty-hint" style={{ color: 'var(--danger)' }}>
            {tableError}
          </div>
        )}
        {!tableError && !activeConnectionId && <div className="empty-hint">选择一个连接</div>}
        {!tableError && activeConnectionId && filtered.length === 0 && !loadingTables && (
          <div className="empty-hint">{query ? '没有匹配的表' : '这个库没有表'}</div>
        )}
        {filtered.map((t) => {
          const key = `${t.schema ?? ''}.${t.name}`
          const open = expanded[key]
          const cols = colCache[key]
          return (
            <div key={key} className="schema-item">
              <div className="schema-row">
                <button
                  className="schema-toggle"
                  onClick={() => void toggle(t)}
                  onDoubleClick={() => void openTable(t.name, t.schema)}
                  title={`${t.name}\n单击：展开字段 · 双击：浏览数据`}
                >
                  <ChevronRight size={12} className={`chev ${open ? 'open' : ''}`} />
                  {t.type === 'view' ? (
                    <Eye size={12} color="var(--violet)" style={{ flex: '0 0 auto' }} />
                  ) : (
                    <Table2 size={12} color="var(--fg-dim)" style={{ flex: '0 0 auto' }} />
                  )}
                  <span className="schema-name">
                    {t.schema ? <span className="schema-db">{t.schema}.</span> : null}
                    {t.name}
                  </span>
                </button>
                <div className="schema-actions">
                  <button
                    className="icon-btn xs"
                    title="浏览数据"
                    onClick={() => void openTable(t.name, t.schema)}
                  >
                    <Table2 size={12} />
                  </button>
                  <button
                    className="icon-btn xs"
                    title="生成 SELECT"
                    onClick={() =>
                      useStore
                        .getState()
                        .newQuery(`SELECT * FROM ${t.schema ? `${t.schema}.` : ''}${t.name} LIMIT 100;`)
                    }
                  >
                    <Play size={11} />
                  </button>
                </div>
              </div>
              {open && (
                <div className="cols">
                  {loadingCol === key && (
                    <div className="tiny-pad muted" style={{ fontSize: 11 }}>
                      <Loader2 size={11} className="spin" /> 加载中…
                    </div>
                  )}
                  {cols?.length === 0 && loadingCol !== key && (
                    <div className="tiny-pad muted" style={{ fontSize: 11 }}>
                      无列信息
                    </div>
                  )}
                  {cols?.map((c) => {
                    const colKey = `${key}.${c.name}`
                    const picked = pickedCol === colKey
                    return (
                      <React.Fragment key={c.name}>
                        <div
                          className={`col-row ${picked ? 'picked' : ''}`}
                          onClick={() => {
                            setPickedCol(picked ? null : colKey)
                            // 右侧数据页只看这一列；再点一次恢复全部列
                            void openTable(t.name, t.schema, picked ? null : c.name)
                          }}
                          title="点击：查看详情，右侧只显示这一列"
                        >
                          <span className={`col-name ${c.isPrimaryKey ? 'pk' : ''}`}>
                            {c.isPrimaryKey && '🔑 '}
                            {c.name}
                          </span>
                          {c.comment && !isBrokenComment(c.comment) && (
                            <span className="col-comment">{c.comment}</span>
                          )}
                          {!c.nullable && <span className="col-null">NN</span>}
                          <span className="col-type">{c.dataType}</span>
                        </div>
                        {picked && <ColumnDetail c={c} table={t.name} />}
                      </React.Fragment>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
