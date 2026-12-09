import React, { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Clipboard, Copy, Eraser, TextSelect } from 'lucide-react'
import { useStore } from '../lib/store'
import { ContextMenu, type MenuPosition } from './ui'

/** 与应用暗色主题一致的终端配色 */
const THEME = {
  background: '#08080a',
  foreground: '#e4e4e9',
  cursor: '#a89dff',
  cursorAccent: '#08080a',
  selectionBackground: 'rgba(139, 124, 248, 0.32)',
  black: '#1c1c22',
  red: '#f2777a',
  green: '#6fd39a',
  yellow: '#f0c674',
  blue: '#7aa6f8',
  magenta: '#b294f8',
  cyan: '#6fcfd8',
  white: '#d4d4dc',
  brightBlack: '#5c5c68',
  brightRed: '#ff9496',
  brightGreen: '#8ee6b2',
  brightYellow: '#ffd98e',
  brightBlue: '#9cc0ff',
  brightMagenta: '#cbb3ff',
  brightCyan: '#94e4ec',
  brightWhite: '#f4f4f7'
}

type Status = 'connecting' | 'open' | 'closed' | 'error'

/**
 * 把剪贴板文字原样送进远端 shell（像 Xshell / PuTTY）。
 * 不用 xterm 的 paste()：它会加“括号粘贴”控制码 ESC[200~，
 * 有些服务器或密码提示不认，结果控制码被当成文字，密码也就错了。
 */
function sendPaste(id: string | null, text: string): void {
  if (!id || !text) return
  window.api.term.write(id, text.replace(/\r?\n/g, '\r'))
}

/**
 * 交互式 SSH 终端（像 Xshell）：会话常驻，cd / 环境变量会保留，
 * top、vim、tail -f、Tab 补全、Ctrl+C 都能用。
 */
export function ServerTerminal({
  serverId,
  visible
}: {
  serverId: string
  visible: boolean
}): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const idRef = useRef<string | null>(null)
  const [status, setStatus] = useState<Status>('connecting')
  const [error, setError] = useState('')
  const [session, setSession] = useState(0) // 加一即重新连接
  // 右键菜单：记下右键那一刻选中的文字，菜单打开后选区可能变化
  const [menu, setMenu] = useState<{ pos: MenuPosition; selection: string } | null>(null)
  // 菜单开着时按键（如 Esc）不能漏进终端，否则会吃掉后面的字符
  const menuOpenRef = useRef(false)
  menuOpenRef.current = menu !== null

  const copyText = async (text: string): Promise<void> => {
    if (!text) return
    await window.api.clipboard.writeText(text)
    useStore.getState().showToast('已复制', 'ok')
  }
  const pasteText = async (): Promise<void> => {
    sendPaste(idRef.current, await window.api.clipboard.readText())
    termRef.current?.focus()
  }

  // 创建终端界面（只建一次）
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const mono =
      getComputedStyle(document.documentElement).getPropertyValue('--mono').trim() ||
      'Consolas, monospace'
    const term = new Terminal({
      fontFamily: mono,
      fontSize: 13,
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: 5000,
      theme: THEME
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)
    termRef.current = term
    fitRef.current = fit

    const copySelection = (): boolean => {
      const sel = term.getSelection()
      if (!sel) return false
      void window.api.clipboard.writeText(sel).then(() => useStore.getState().showToast('已复制', 'ok'))
      return true
    }
    const paste = (): void => {
      void window.api.clipboard.readText().then((text) => sendPaste(idRef.current, text))
    }

    // 有选中文字时 Ctrl+C 复制，否则照常发中断；Ctrl+V、Ctrl+Shift+V、Shift+Insert 粘贴
    term.attachCustomKeyEventHandler((e) => {
      if (menuOpenRef.current) return false
      if (e.type !== 'keydown') return true
      const key = e.key.toLowerCase()
      if (e.ctrlKey && !e.shiftKey && key === 'c' && term.hasSelection()) {
        copySelection()
        term.clearSelection()
        return false
      }
      if (e.ctrlKey && e.shiftKey && key === 'c') {
        copySelection()
        return false
      }
      if ((e.ctrlKey && key === 'v') || (e.shiftKey && key === 'insert')) {
        e.preventDefault() // 不让浏览器再触发一次原生粘贴，避免贴两遍
        paste()
        return false
      }
      return true
    })
    // 右键：弹出菜单（复制 / 粘贴 / 全选 / 清屏）
    const onContext = (e: MouseEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      setMenu({ pos: { x: e.clientX, y: e.clientY }, selection: term.getSelection() })
    }
    host.addEventListener('contextmenu', onContext)
    // 浏览器原生粘贴（Ctrl+V 等）也改成原样发送，不走 xterm 的括号粘贴
    const onPaste = (e: ClipboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      sendPaste(idRef.current, e.clipboardData?.getData('text/plain') ?? '')
    }
    host.addEventListener('paste', onPaste, true)

    const input = term.onData((data) => {
      if (idRef.current) window.api.term.write(idRef.current, data)
      else if (data === '\r') setSession((n) => n + 1) // 断开后按 Enter 重连
    })
    const resize = term.onResize(({ cols, rows }) => {
      if (idRef.current) window.api.term.resize(idRef.current, cols, rows)
    })
    const ro = new ResizeObserver(() => {
      if (host.clientWidth > 0 && host.clientHeight > 0) fit.fit()
    })
    ro.observe(host)

    return () => {
      ro.disconnect()
      input.dispose()
      resize.dispose()
      host.removeEventListener('contextmenu', onContext)
      host.removeEventListener('paste', onPaste, true)
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [])

  // 打开 / 重开远端 shell
  useEffect(() => {
    const term = termRef.current
    const fit = fitRef.current
    if (!term || !fit) return
    let cancelled = false
    let myId: string | null = null
    // 会话 id 回来之前到的数据先存着
    const early = new Map<string, string[]>()

    const offData = window.api.term.onData((id, data) => {
      if (id === myId) term.write(data)
      else if (!myId) early.set(id, [...(early.get(id) ?? []), data])
    })
    const offExit = window.api.term.onExit((id) => {
      if (id !== myId) return
      idRef.current = null
      setStatus('closed')
      term.write('\r\n\x1b[90m[连接已关闭 · 按 Enter 重新连接]\x1b[0m\r\n')
    })

    setStatus('connecting')
    setError('')
    if (hostRef.current && hostRef.current.clientWidth > 0) fit.fit()
    window.api.term
      .open(serverId, term.cols, term.rows)
      .then((id) => {
        if (cancelled) {
          window.api.term.close(id)
          return
        }
        myId = id
        idRef.current = id
        for (const chunk of early.get(id) ?? []) term.write(chunk)
        early.clear()
        setStatus('open')
        term.focus()
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setStatus('error')
        setError(err instanceof Error ? err.message : String(err))
      })

    return () => {
      cancelled = true
      offData()
      offExit()
      if (myId) window.api.term.close(myId)
      idRef.current = null
    }
  }, [serverId, session])

  // 切回终端页时重新量尺寸并聚焦
  useEffect(() => {
    if (!visible) return
    const t = window.setTimeout(() => {
      if (hostRef.current && hostRef.current.clientWidth > 0) fitRef.current?.fit()
      termRef.current?.focus()
    }, 30)
    return () => window.clearTimeout(t)
  }, [visible])

  return (
    <div className="sc-xterm-wrap" style={visible ? undefined : { display: 'none' }}>
      <div className="sc-xterm-bar">
        <span className={`sc-dot ${status === 'open' ? 'on' : 'off'}`} />
        <span className="dim">
          {status === 'connecting' && '正在打开终端…'}
          {status === 'open' && '交互终端 · 选中文字后右键复制，右键也可粘贴'}
          {status === 'closed' && '连接已关闭'}
          {status === 'error' && '无法打开终端'}
        </span>
        <div className="spacer" />
        {(status === 'closed' || status === 'error') && (
          <button className="btn xs" onClick={() => setSession((n) => n + 1)}>
            重新连接
          </button>
        )}
      </div>
      {status === 'error' && <div className="sc-xterm-error">{error}</div>}
      <div className="sc-xterm" ref={hostRef} />
      {menu && (
        <ContextMenu pos={menu.pos} onClose={() => setMenu(null)}>
          <button
            className="menu-item"
            disabled={!menu.selection}
            onClick={() => {
              void copyText(menu.selection)
              termRef.current?.clearSelection()
              setMenu(null)
              termRef.current?.focus()
            }}
          >
            <Copy size={13} /> 复制
            <span className="menu-key">Ctrl+C</span>
          </button>
          <button
            className="menu-item"
            onClick={() => {
              setMenu(null)
              void pasteText()
            }}
          >
            <Clipboard size={13} /> 粘贴
            <span className="menu-key">Ctrl+V</span>
          </button>
          <div className="menu-sep" />
          <button
            className="menu-item"
            onClick={() => {
              setMenu(null)
              termRef.current?.selectAll()
            }}
          >
            <TextSelect size={13} /> 全选
          </button>
          <button
            className="menu-item"
            onClick={() => {
              setMenu(null)
              termRef.current?.clear()
              termRef.current?.focus()
            }}
          >
            <Eraser size={13} /> 清屏
          </button>
        </ContextMenu>
      )}
    </div>
  )
}
