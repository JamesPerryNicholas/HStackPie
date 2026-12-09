import React, { useEffect, useMemo, useState } from 'react'
import {
  Search,
  Table2,
  Plus,
  Settings as SettingsIcon,
  Server as ServerIcon,
  Play,
  Sparkles,
  History
} from 'lucide-react'
import { useStore } from '../lib/store'

interface Cmd {
  id: string
  label: string
  hint?: string
  icon: React.ReactNode
  run: () => void
  group: string
}

export function CommandPalette({
  onNewConnection,
  onNewServer,
  onOpenSettings
}: {
  onNewConnection: () => void
  onNewServer: () => void
  onOpenSettings: () => void
}): React.JSX.Element {
  const {
    tables,
    connections,
    selectConnection,
    openTable,
    newQuery,
    setCommandOpen,
    setAiOpen,
    setHistoryOpen,
    activeConnectionId
  } = useStore()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  const commands = useMemo<Cmd[]>(() => {
    const list: Cmd[] = [
      {
        id: 'new-query',
        label: '新建查询',
        hint: 'Ctrl+T',
        icon: <Plus size={14} />,
        group: '操作',
        run: () => newQuery()
      },
      {
        id: 'new-conn',
        label: '新建数据库连接',
        icon: <Plus size={14} />,
        group: '操作',
        run: onNewConnection
      },
      {
        id: 'new-server',
        label: '新建 SSH 服务器',
        icon: <ServerIcon size={14} />,
        group: '操作',
        run: onNewServer
      },
      {
        id: 'ai',
        label: '打开智能体',
        icon: <Sparkles size={14} />,
        group: '操作',
        run: () => setAiOpen(true)
      },
      {
        id: 'history',
        label: '显示查询历史',
        icon: <History size={14} />,
        group: '操作',
        run: () => setHistoryOpen(true)
      },
      {
        id: 'settings',
        label: '打开设置',
        icon: <SettingsIcon size={14} />,
        group: '操作',
        run: onOpenSettings
      }
    ]
    for (const c of connections) {
      list.push({
        id: `conn-${c.id}`,
        label: c.name,
        hint: c.type,
        icon: <Play size={14} />,
        group: '切换连接',
        run: () => {
          setCommandOpen(false)
          void selectConnection(c.id)
        }
      })
    }
    if (activeConnectionId) {
      for (const t of tables) {
        list.push({
          id: `table-${t.schema ?? ''}-${t.name}`,
          label: t.name,
          hint: t.schema ?? 'table',
          icon: <Table2 size={14} />,
          group: '打开表',
          run: () => {
            setCommandOpen(false)
            void openTable(t.name, t.schema)
          }
        })
      }
    }
    return list
  }, [
    connections,
    tables,
    activeConnectionId,
    newQuery,
    onNewConnection,
    onNewServer,
    onOpenSettings,
    selectConnection,
    openTable,
    setAiOpen,
    setHistoryOpen,
    setCommandOpen
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return commands
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)
    )
  }, [commands, query])

  useEffect(() => setActive(0), [query])

  const grouped = useMemo(() => {
    const map = new Map<string, Cmd[]>()
    for (const c of filtered) {
      if (!map.has(c.group)) map.set(c.group, [])
      map.get(c.group)!.push(c)
    }
    return [...map.entries()]
  }, [filtered])

  const flat = grouped.flatMap(([, items]) => items)

  return (
    <div className="cmd-mask" onMouseDown={() => setCommandOpen(false)}>
      <div className="cmd" onMouseDown={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索表、连接或命令…"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setCommandOpen(false)
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(a + 1, flat.length - 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(a - 1, 0))
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              flat[active]?.run()
            }
          }}
        />
        <div className="cmd-list" style={{ flex: '0 1 auto', maxHeight: 'calc(62vh - 46px)' }}>
          {flat.length === 0 && <div className="cmd-empty">没有匹配项</div>}
          {grouped.map(([group, items]) => (
            <div key={group}>
              <div className="menu-label">{group}</div>
              {items.map((c) => {
                const idx = flat.indexOf(c)
                return (
                  <button
                    key={c.id}
                    className={`cmd-item ${idx === active ? 'active' : ''}`}
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => {
                      setCommandOpen(false)
                      c.run()
                    }}
                  >
                    <span style={{ color: 'var(--fg-dim)', display: 'flex' }}>{c.icon}</span>
                    {c.label}
                    {c.hint && <span className="cmd-hint">{c.hint}</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function HistoryPanel({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { history, connections, newQuery, refreshHistory, clearHistory, activeConnectionId } =
    useStore()
  const [onlyCurrent, setOnlyCurrent] = useState(false)

  useEffect(() => {
    void refreshHistory()
  }, [refreshHistory])

  const items = onlyCurrent
    ? history.filter((h) => h.connectionId === activeConnectionId)
    : history

  return (
    <aside className="history-panel">
      <div className="history-head">
        <History size={14} color="var(--fg-muted)" />
        查询历史
        <div className="spacer" />
        <button
          className={`icon-btn xs ${onlyCurrent ? 'active' : ''}`}
          title="只看当前连接"
          onClick={() => setOnlyCurrent(!onlyCurrent)}
        >
          <Search size={12} />
        </button>
        <button
          className="icon-btn xs"
          title="清空历史"
          onClick={async () => {
            await clearHistory()
          }}
        >
          ×
        </button>
        <button className="icon-btn xs" title="关闭" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className="history-list">
        {items.length === 0 && <div className="empty-hint">还没有执行过查询</div>}
        {items.map((h) => {
          const conn = connections.find((c) => c.id === h.connectionId)
          return (
            <button
              key={h.id}
              className="history-item"
              onClick={() => newQuery(h.sql, '历史查询')}
              title="点击填回编辑器"
            >
              <div className="history-sql">{h.sql}</div>
              <div className="history-meta">
                <span className={h.success ? 'ok' : 'bad'}>{h.success ? '成功' : '失败'}</span>
                <span>{conn?.name ?? '未知连接'}</span>
                <span>{h.durationMs} ms</span>
                {h.success && <span>{h.rowCount} 行</span>}
              </div>
            </button>
          )
        })}
      </div>
    </aside>
  )
}
