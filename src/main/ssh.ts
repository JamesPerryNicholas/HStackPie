import { Client, type ClientChannel } from 'ssh2'
import net from 'node:net'
import type { CommandResult, HostMetrics, ServerConfig } from '../shared/types'

interface Session {
  client: Client
  serverId: string
  ready: boolean
  pending: Array<() => void>
}

const sessions = new Map<string, Session>()
const OUTPUT_CAP = 400 * 1024

function connect(cfg: ServerConfig): Promise<Client> {
  return new Promise((resolve, reject) => {
    const client = new Client()
    const timer = setTimeout(() => {
      client.removeAllListeners()
      client.end()
      reject(new Error(`连接 ${cfg.host}:${cfg.port} 超时（20 秒）`))
    }, 20000)

    client.once('ready', () => {
      clearTimeout(timer)
      resolve(client)
    })
    client.once('error', (err) => {
      clearTimeout(timer)
      reject(new Error(`SSH 连接失败：${err.message}`))
    })

    client.connect({
      host: cfg.host,
      port: cfg.port,
      username: cfg.username,
      password: cfg.authType === 'password' ? cfg.password : undefined,
      privateKey: cfg.authType === 'privateKey' ? cfg.privateKey : undefined,
      passphrase: cfg.passphrase || undefined,
      readyTimeout: 20000,
      keepaliveInterval: 20000,
      keepaliveCountMax: 3
    })
  })
}

/** 取得（或建立）到服务器的持久会话 */
export async function getSession(cfg: ServerConfig): Promise<Client> {
  const existing = sessions.get(cfg.id)
  if (existing?.ready) return existing.client
  if (existing) sessions.delete(cfg.id)

  const client = await connect(cfg)
  const session: Session = { client, serverId: cfg.id, ready: true, pending: [] }
  client.on('close', () => {
    if (sessions.get(cfg.id)?.client === client) sessions.delete(cfg.id)
  })
  client.on('error', () => {
    if (sessions.get(cfg.id)?.client === client) sessions.delete(cfg.id)
  })
  sessions.set(cfg.id, session)
  return client
}

export function isSessionOpen(serverId: string): boolean {
  return Boolean(sessions.get(serverId)?.ready)
}

export function closeSession(serverId: string): void {
  const s = sessions.get(serverId)
  if (!s) return
  sessions.delete(serverId)
  s.client.end()
}

export function closeAllSessions(): void {
  for (const [, s] of sessions) s.client.end()
  sessions.clear()
}

interface ExecOptions {
  /** 超时毫秒，默认 30 秒 */
  timeoutMs?: number
  signal?: AbortSignal
}

/** 在服务器上执行单条命令（非交互式） */
export async function execCommand(
  cfg: ServerConfig,
  command: string,
  opts: ExecOptions = {}
): Promise<CommandResult> {
  const client = await getSession(cfg)
  const started = Date.now()
  const timeoutMs = opts.timeoutMs ?? 30000

  return new Promise<CommandResult>((resolve, reject) => {
    let settled = false
    const finish = (fn: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', onAbort)
      fn()
    }

    const onAbort = (): void => {
      finish(() => reject(new Error('命令已取消')))
    }

    const timer = setTimeout(() => {
      finish(() => reject(new Error(`命令执行超时（${timeoutMs / 1000} 秒）`)))
    }, timeoutMs)

    if (opts.signal?.aborted) {
      onAbort()
      return
    }
    opts.signal?.addEventListener('abort', onAbort)

    client.exec(command, { pty: false }, (err, stream) => {
      if (err) {
        finish(() => reject(new Error(`执行失败：${err.message}`)))
        return
      }

      let stdout = ''
      let stderr = ''
      let truncated = false

      const append = (target: 'out' | 'err', chunk: Buffer): void => {
        const text = chunk.toString('utf8')
        if (target === 'out') {
          if (stdout.length + text.length > OUTPUT_CAP) {
            stdout += text.slice(0, Math.max(0, OUTPUT_CAP - stdout.length))
            truncated = true
          } else stdout += text
        } else {
          if (stderr.length + text.length > OUTPUT_CAP) {
            stderr += text.slice(0, Math.max(0, OUTPUT_CAP - stderr.length))
            truncated = true
          } else stderr += text
        }
      }

      stream.on('data', (d: Buffer) => append('out', d))
      stream.stderr.on('data', (d: Buffer) => append('err', d))
      stream.on('close', (code: number | null) => {
        finish(() =>
          resolve({
            stdout,
            stderr,
            exitCode: code,
            durationMs: Date.now() - started,
            truncated
          })
        )
      })
    })
  })
}

/** 建立到目标数据库的本地转发端口，复用同一 SSH 会话 */
export async function forwardPort(
  cfg: ServerConfig,
  targetHost: string,
  targetPort: number
): Promise<{ localPort: number; close: () => void }> {
  const client = await getSession(cfg)
  let serverRef: net.Server | null = null

  const localPort = await new Promise<number>((resolve, reject) => {
    const srv = net.createServer((socket) => {
      client.forwardOut('127.0.0.1', 0, targetHost, targetPort, (err, stream) => {
        if (err) {
          socket.destroy()
          return
        }
        const onErr = (): void => {
          socket.destroy()
          stream.destroy()
        }
        socket.on('error', onErr)
        stream.on('error', onErr)
        socket.pipe(stream).pipe(socket)
      })
    })
    srv.once('error', (err) => reject(new Error(`创建本地转发端口失败：${err.message}`)))
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      if (addr && typeof addr === 'object') {
        serverRef = srv
        resolve(addr.port)
      } else reject(new Error('无法获取转发端口'))
    })
  })

  return {
    localPort,
    close: () => {
      try {
        serverRef?.close()
      } catch {
        /* ignore */
      }
    }
  }
}

/** 采集主机指标：Linux 与 macOS 通用（BSD/mac 用 sysctl 兜底） */
export async function collectMetrics(cfg: ServerConfig): Promise<HostMetrics> {
  const script = `
set +e
echo "##uptime"
uptime 2>/dev/null | head -1
echo "##load"
cat /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null
echo "##cpu"
nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null
echo "##mem"
cat /proc/meminfo 2>/dev/null | grep -E '^(MemTotal|MemAvailable|MemFree|SwapTotal|SwapFree):'
echo "##disk"
df -k / 2>/dev/null | tail -1
echo "##mounts"
df -kP -x tmpfs -x devtmpfs -x squashfs -x overlay 2>/dev/null | awk 'NR>1 {print $1, $2, $3, $6}' | head -6
echo "##os"
(uname -s 2>/dev/null; cat /etc/os-release 2>/dev/null | grep '^PRETTY_NAME=' | head -1) | tr '\\n' ' '
echo
echo "##kernel"
uname -r 2>/dev/null
echo "##host"
hostname 2>/dev/null
echo "##proc"
ps -e 2>/dev/null | wc -l
echo "##top"
ps -eo pid,pcpu,pmem,comm --sort=-pcpu 2>/dev/null | head -6 || ps aux 2>/dev/null | head -6
`
  const res = await execCommand(cfg, script, { timeoutMs: 20000 })
  const out = res.stdout

  const section = (name: string): string => {
    const re = new RegExp(`##${name}\\n([\\s\\S]*?)(?=\\n##|$)`)
    return re.exec(out)?.[1]?.trim() ?? ''
  }

  const mem: Record<string, number> = {}
  for (const line of section('mem').split('\n')) {
    const m = /^(MemTotal|MemAvailable|MemFree|SwapTotal|SwapFree):\s+(\d+)/.exec(line.trim())
    if (m) mem[m[1]] = Number(m[2])
  }

  const diskLine = section('disk').trim().split(/\s+/)
  const loadRaw = section('load')
  let loadAvg: [number, number, number] | null = null
  if (loadRaw) {
    const nums = loadRaw.replace(/[{}]/g, '').match(/[\d.]+/g)
    if (nums && nums.length >= 3) {
      loadAvg = [Number(nums[0]), Number(nums[1]), Number(nums[2])]
    }
  }

  const topProcesses = section('top')
    .split('\n')
    .slice(1)
    .map((line) => {
      const parts = line.trim().split(/\s+/)
      if (parts.length < 4) return null
      return { pid: parts[0], cpu: parts[1], mem: parts[2], command: parts.slice(3).join(' ') }
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 5)

  const mounts = section('mounts')
    .split('\n')
    .map((line) => {
      const parts = line.trim().split(/\s+/)
      if (parts.length < 4) return null
      const total = Number(parts[1])
      const used = Number(parts[2])
      if (!total) return null
      return {
        filesystem: parts[0],
        mount: parts[3],
        totalKb: total,
        usedKb: used,
        pct: Math.round((used / total) * 100)
      }
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 6)

  return {
    uptime: section('uptime'),
    loadAvg,
    cpuCount: Number(section('cpu')) || 0,
    memTotalKb: mem.MemTotal ?? 0,
    memAvailableKb: mem.MemAvailable ?? mem.MemFree ?? 0,
    swapTotalKb: mem.SwapTotal ?? 0,
    swapFreeKb: mem.SwapFree ?? 0,
    diskTotalKb: Number(diskLine[1]) || 0,
    diskUsedKb: Number(diskLine[2]) || 0,
    diskMount: diskLine[5] ?? '/',
    osName: section('os'),
    kernel: section('kernel'),
    hostname: section('host'),
    processes: Number(section('proc')) || 0,
    topProcesses,
    mounts,
    collectedAt: Date.now()
  }
}

/** 测试 SSH 登录 */
export async function testSsh(server: ServerConfig): Promise<void> {
  const client = await connect(server)
  client.end()
}
