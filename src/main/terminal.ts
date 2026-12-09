import { randomUUID } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'
import type { WebContents } from 'electron'
import type { ClientChannel } from 'ssh2'
import type { ServerConfig } from '../shared/types'
import { getSession } from './ssh'

/**
 * 交互式终端：在已有 SSH 会话上开一个带 PTY 的 shell，
 * 输出实时推给渲染进程，键盘输入原样写回。和 Xshell 一样，命令不再经过只读策略检查。
 */
interface Term {
  id: string
  serverId: string
  stream: ClientChannel
  owner: WebContents
}

const terms = new Map<string, Term>()

const clampSize = (n: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, Math.floor(Number.isFinite(n) ? n : min)))

export async function openTerminal(
  cfg: ServerConfig,
  owner: WebContents,
  cols: number,
  rows: number
): Promise<string> {
  const client = await getSession(cfg)
  const c = clampSize(cols, 20, 500)
  const r = clampSize(rows, 5, 200)

  return new Promise((resolve, reject) => {
    client.shell({ term: 'xterm-256color', cols: c, rows: r }, (err, stream) => {
      if (err) {
        reject(new Error(`打开终端失败：${err.message}`))
        return
      }
      const id = randomUUID()
      const term: Term = { id, serverId: cfg.id, stream, owner }
      terms.set(id, term)

      // UTF-8 多字节字符可能被拆在两个数据块里，用解码器拼好再发
      const out = new StringDecoder('utf8')
      const err2 = new StringDecoder('utf8')
      const send = (text: string): void => {
        if (text && !owner.isDestroyed()) owner.send('term:data', id, text)
      }
      stream.on('data', (chunk: Buffer) => send(out.write(chunk)))
      stream.stderr.on('data', (chunk: Buffer) => send(err2.write(chunk)))
      stream.on('close', () => {
        send(out.end())
        terms.delete(id)
        if (!owner.isDestroyed()) owner.send('term:exit', id)
      })

      // 窗口关闭/刷新时一并关掉它开的终端
      owner.once('destroyed', () => closeTerminal(id))
      resolve(id)
    })
  })
}

export function writeTerminal(id: string, data: string): void {
  const t = terms.get(id)
  if (t && typeof data === 'string') t.stream.write(data)
}

export function resizeTerminal(id: string, cols: number, rows: number): void {
  const t = terms.get(id)
  if (!t) return
  t.stream.setWindow(clampSize(rows, 5, 200), clampSize(cols, 20, 500), 0, 0)
}

export function closeTerminal(id: string): void {
  const t = terms.get(id)
  if (!t) return
  terms.delete(id)
  t.stream.close()
}

/** 服务器断开或被删除时，关掉它的所有终端 */
export function closeServerTerminals(serverId: string): void {
  for (const t of [...terms.values()]) if (t.serverId === serverId) closeTerminal(t.id)
}

export function closeAllTerminals(): void {
  for (const id of [...terms.keys()]) closeTerminal(id)
}
