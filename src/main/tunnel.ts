import net from 'node:net'
import type { ServerConfig } from '../shared/types'
import { forwardPort, getSession } from './ssh'

interface Tunnel {
  server: net.Server | null
  close: () => void
  localPort: number
}

const tunnels = new Map<string, Tunnel>()

/** 建立（或复用）到目标数据库的本地转发端口 */
export async function ensureTunnel(
  server: ServerConfig,
  targetHost: string,
  targetPort: number
): Promise<number> {
  const key = `${server.id}:${targetHost}:${targetPort}`
  const existing = tunnels.get(key)
  if (existing) return existing.localPort

  const { localPort, close } = await forwardPort(server, targetHost, targetPort)
  tunnels.set(key, { server: null, close, localPort })
  return localPort
}

export function closeTunnelsForServer(serverId: string): void {
  for (const [key, t] of tunnels) {
    if (key.startsWith(`${serverId}:`)) {
      t.close()
      tunnels.delete(key)
    }
  }
}

export function closeAllTunnels(): void {
  for (const [, t] of tunnels) t.close()
  tunnels.clear()
}

export async function testSshConnection(server: ServerConfig): Promise<void> {
  const client = await getSession(server)
  await new Promise<void>((resolve, reject) => {
    client.exec('echo ok', (err, stream) => {
      if (err) {
        reject(new Error(`SSH 登录成功但执行失败：${err.message}`))
        return
      }
      stream.on('close', () => resolve())
      stream.resume()
    })
  })
}
