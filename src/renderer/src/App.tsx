import React, { useCallback, useEffect, useState } from 'react'
import {
  Search,
  Plus,
  Server as ServerIcon,
  X,
  Table2,
  FileCode2,
  History,
  CheckCircle2,
  AlertCircle,
  Info
} from 'lucide-react'
import {
  activeDataTab,
  activeQueryTab,
  dbTypeOf,
  useStore
} from './lib/store'
import { Sidebar } from './components/Sidebar'
import { QueryView } from './components/QueryView'
import { ServerConsole } from './components/ServerConsole'
import { TableDataView } from './components/TableDataView'
import { AiPanel } from './components/AiPanel'
import { CommandPalette, HistoryPanel } from './components/Panels'
import { ConnectionDialog, ServerDialog, SettingsDialog } from './components/Dialogs'
import { dbColor } from './components/ui'
import { UpdateBanner } from './components/Update'
import type { DatabaseConnectionConfig, ServerConfig } from '../../shared/types'

type DialogState =
  | { kind: 'connection'; initial?: DatabaseConnectionConfig | null }
  | { kind: 'server'; initial?: ServerConfig | null }
  | { kind: 'settings' }
  | null

export default function App(): React.JSX.Element {
  const {
    init,
    servers,
    connections,
    activeConnectionId,
    centerView,
    queryTabs,
    dataTabs,
    activeQueryTabId,
    activeDataTabId,
    setActiveQueryTab,
    setActiveDataTab,
    closeQueryTab,
    closeDataTab,
    newQuery,
    aiOpen,
    historyOpen,
    setHistoryOpen,
    commandOpen,
    setCommandOpen,
    toast,
    settings,
    sidebarCollapsed,
    toggleSidebar
  } = useStore()

  const [dialog, setDialog] = useState<DialogState>(null)
  const [booting, setBooting] = useState(true)
  const [bootError, setBootError] = useState<string | null>(null)

  useEffect(() => {
    init()
      .catch((err) => setBootError(err instanceof Error ? err.message : String(err)))
      .finally(() => setBooting(false))
  }, [init])

  // 全局快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      if (e.key === 'k' || e.key === 'K') {
        e.preventDefault()
        e.stopPropagation()
        setCommandOpen(true)
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault()
        toggleSidebar()
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault()
        newQuery()
      } else if ((e.key === 'i' || e.key === 'I') && e.shiftKey) {
        e.preventDefault()
        useStore.getState().setAiOpen(!useStore.getState().aiOpen)
      } else if ((e.key === 'h' || e.key === 'H') && e.shiftKey) {
        e.preventDefault()
        setHistoryOpen(!useStore.getState().historyOpen)
      }
    }
    // 捕获阶段注册，先于输入框处理
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [setCommandOpen, toggleSidebar, newQuery, setHistoryOpen])

  const activeServerId = useStore((st) => st.activeServerId)
  const serverOnline = useStore((st) => st.serverOnline)
  const currentServer = servers.find((sv) => sv.id === activeServerId) ?? null
  const activeConn = connections.find((c) => c.id === activeConnectionId) ?? null
  const activeServer = activeConn?.serverId
    ? servers.find((s) => s.id === activeConn.serverId)
    : undefined
  const queryTab = useStore(activeQueryTab)
  const dataTab = useStore(activeDataTab)

  const fontSize = settings?.fontSize ?? 13

  return (
    <div className="app" style={{ ['--editor-font-size' as string]: `${fontSize}px` }}>
      <Sidebar
        onNewConnection={() => setDialog({ kind: 'connection' })}
        onNewServer={() => setDialog({ kind: 'server' })}
        onEditConnection={(c) => setDialog({ kind: 'connection', initial: c })}
        onEditServer={(id) => {
          const s = servers.find((x) => x.id === id)
          if (s) setDialog({ kind: 'server', initial: s })
        }}
        onOpenSettings={() => setDialog({ kind: 'settings' })}
      />

      <main className="main">
        <div className="topbar">
          <div className="topbar-title">
            {centerView === 'server' && currentServer ? (
              <>
                <span className={`status-dot ${serverOnline[currentServer.id] ? 'on' : 'off'}`} />
                <span>{currentServer.name}</span>
                <span className="via mono">
                  {currentServer.username}@{currentServer.host}:{currentServer.port}
                </span>
              </>
            ) : (
              <>
                {activeConn && (
                  <span
                    className="conn-dot"
                    style={{
                      background: dbColor(activeConn.id, activeConn.color),
                      width: 8,
                      height: 8,
                      borderRadius: '50%'
                    }}
                  />
                )}
                <span>{activeConn?.name ?? '未选择连接'}</span>
                {activeConn && <span className={`tag ${activeConn.type}`}>{activeConn.type}</span>}
                {activeServer && <span className="via">经 {activeServer.name} 隧道</span>}
              </>
            )}
          </div>

          <div className="topbar-actions">
            <button className="search-trigger" onClick={() => setCommandOpen(true)}>
              <Search size={13} />
              搜索表 / 命令
              <kbd className="kbd">Ctrl K</kbd>
            </button>
            <button
              className="icon-btn"
              title="新建查询 (Ctrl+T)"
              onClick={() => newQuery()}
            >
              <Plus size={15} />
            </button>
            <button
              className="icon-btn"
              title="新建服务器"
              onClick={() => setDialog({ kind: 'server' })}
            >
              <ServerIcon size={15} />
            </button>
          </div>
        </div>

        <div className="tabbar">
          <div className="tabs">
            {centerView === 'server' ? (
              currentServer && (
                <div
                  className="tab active"
                  onClick={() => useStore.getState().selectServer(currentServer.id)}
                  title={`${currentServer.name} 控制台`}
                >
                  <ServerIcon size={12} color="var(--ok)" />
                  <span>{currentServer.name}</span>
                  <button
                    className="tab-close"
                    onClick={(e) => {
                      e.stopPropagation()
                      void useStore.getState().selectServer(null)
                    }}
                    aria-label="关闭"
                  >
                    <X size={12} />
                  </button>
                </div>
              )
            ) : (
              <>
                {queryTabs.map((t) => (
                  <div
                    key={t.id}
                    className={`tab ${centerView === 'query' && t.id === activeQueryTabId ? 'active' : ''}`}
                    onClick={() => setActiveQueryTab(t.id)}
                    title={t.title}
                  >
                    <FileCode2 size={12} color="var(--fg-dim)" />
                    <span>{t.title}</span>
                    {t.running && (
                      <span className="spin" style={{ display: 'flex' }}>
                        ●
                      </span>
                    )}
                    <button
                      className="tab-close"
                      onClick={(e) => {
                        e.stopPropagation()
                        closeQueryTab(t.id)
                      }}
                      aria-label="关闭"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {dataTabs.map((t) => (
                  <div
                    key={t.id}
                    className={`tab ${centerView === 'data' && t.id === activeDataTabId ? 'active' : ''}`}
                    onClick={() => setActiveDataTab(t.id)}
                    title={t.title}
                  >
                    <Table2 size={12} color="var(--violet)" />
                    <span>{t.title}</span>
                    <button
                      className="tab-close"
                      onClick={(e) => {
                        e.stopPropagation()
                        closeDataTab(t.id)
                      }}
                      aria-label="关闭"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
          {centerView !== 'server' && (
            <button className="icon-btn tab-add" title="新建查询" onClick={() => newQuery()}>
              <Plus size={15} />
            </button>
          )}
        </div>

        <div className="workspace">
          {bootError ? (
            <div className="result-empty" style={{ color: 'var(--danger)' }}>
              初始化失败：{bootError}
            </div>
          ) : booting ? (
            <div className="result-empty">正在启动…</div>
          ) : centerView === 'server' && currentServer ? (
            <ServerConsole key={currentServer.id} server={currentServer} />
          ) : centerView === 'data' && dataTab ? (
            <TableDataView key={dataTab.id} tab={dataTab} />
          ) : queryTab ? (
            <QueryView key={queryTab.id} />
          ) : null}
          {historyOpen && <HistoryPanel onClose={() => setHistoryOpen(false)} />}
          {aiOpen && <AiPanel />}
        </div>
      </main>

      {dialog?.kind === 'connection' && (
        <ConnectionDialog initial={dialog.initial} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'server' && (
        <ServerDialog initial={dialog.initial} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
      {commandOpen && (
        <CommandPalette
          onNewConnection={() => {
            setCommandOpen(false)
            setDialog({ kind: 'connection' })
          }}
          onNewServer={() => {
            setCommandOpen(false)
            setDialog({ kind: 'server' })
          }}
          onOpenSettings={() => {
            setCommandOpen(false)
            setDialog({ kind: 'settings' })
          }}
        />
      )}

      {toast && (
        <div className={`toast ${toast.kind}`}>
          {toast.kind === 'ok' ? (
            <CheckCircle2 size={14} color="var(--ok)" />
          ) : toast.kind === 'error' ? (
            <AlertCircle size={14} color="var(--danger)" />
          ) : (
            <Info size={14} />
          )}
          {toast.text}
        </div>
      )}

      <UpdateBanner />
    </div>
  )
}

