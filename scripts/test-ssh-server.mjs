import ssh2 from 'ssh2'
const { Server } = ssh2
import { generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { exec } from 'node:child_process'

const dir = 'D:/H StackPie/.tmp-sshtest'
fs.mkdirSync(dir, { recursive: true })

// 生成测试用主机密钥
const hostKey = path.join(dir, 'host_key')
if (!fs.existsSync(hostKey)) {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'pkcs1', format: 'pem' }
  })
  fs.writeFileSync(hostKey, privateKey)
}

const PORT = 2222
const USER = 'testuser'
const PASS = 'testpass'

/** 内置的假命令执行器：模拟 Linux 命令输出，避免在 Windows 上跑真 shell */
function fakeExec(command) {
  const c = command.trim()

  if (c.includes('##uptime') || c.startsWith('uptime')) {
    return {
      out: `##uptime\n 14:32:01 up 12 days,  3:41,  1 user,  load average: 0.42, 0.38, 0.31
##load
0.42 0.38 0.31 2/312 45123
##cpu
8
##mem
MemTotal:       16332640 kB
MemAvailable:    9876543 kB
MemFree:         2345678 kB
SwapTotal:       2097148 kB
SwapFree:        2097000 kB
##disk
/dev/sda1     102400000  41234567 61165433  41% /
##mounts
/dev/sda1 102400000 41234567 /
/dev/sdb1 204800000 61440000 /data
tmpfs 8192000 0 /run
##os
Linux Ubuntu 22.04.4 LTS
##kernel
5.15.0-105-generic
##host
prod-web-01
##proc
312
##top
PID %CPU %MEM COMMAND
1234 12.5 3.2 nginx
5678  8.1 5.4 mysqld
9012  3.3 1.1 node
`,
      code: 0
    }
  }
  if (c.startsWith('df')) {
    return {
      out: 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        98G   40G   58G  41% /\n',
      code: 0
    }
  }
  if (c.startsWith('free')) {
    return { out: '               total        used        free\nMem:            15Gi       6.2Gi       2.2Gi\n', code: 0 }
  }
  if (c.startsWith('uname')) {
    return { out: 'Linux prod-web-01 5.15.0-105-generic #115-Ubuntu SMP x86_64 GNU/Linux\n', code: 0 }
  }
  if (c.startsWith('echo')) {
    return { out: `${c.replace(/^echo\s+/, '').replace(/["']/g, '')}\n`, code: 0 }
  }
  if (c.includes('systemctl status')) {
    return { out: '● nginx.service - A high performance web server\n   Loaded: loaded\n   Active: active (running)\n', code: 0 }
  }
  if (c.startsWith('journalctl')) {
    return { out: 'Mar 05 14:30:01 prod-web-01 systemd[1]: Started Daily apt upgrade\n', code: 0 }
  }
  if (c.startsWith('ps ')) {
    return { out: 'USER PID %CPU %MEM COMMAND\nroot 1234 12.5 3.2 nginx\nroot 5678 8.1 5.4 mysqld\n', code: 0 }
  }
  if (c.startsWith('ss ') || c.startsWith('netstat')) {
    return { out: 'State  Recv-Q Send-Q Local Address:Port\nLISTEN 0      128      0.0.0.0:22\nLISTEN 0      128      0.0.0.0:80\n', code: 0 }
  }
  if (c.startsWith('cat /etc/os-release')) {
    return { out: 'PRETTY_NAME="Ubuntu 22.04.4 LTS"\n', code: 0 }
  }
  if (c.includes('mkdir') || c.includes('touch')) {
    return { out: '', code: 0 }
  }
  // 其余命令：真实执行（仅在本机测试环境，用于验证写操作确实生效）
  return null
}

const server = new Server({ hostKeys: [fs.readFileSync(hostKey)] }, (client) => {
  // 客户端中途断开是测试常态，不要让服务进程退出
  client.on('error', () => undefined)

  client.on('authentication', (ctx) => {
    if (ctx.method === 'password' && ctx.username === USER && ctx.password === PASS) {
      ctx.accept()
    } else {
      ctx.reject(['password'])
    }
  })

  client.on('ready', () => {
    client.on('session', (accept) => {
      const session = accept()
      session.on('exec', (acceptExec, _reject, info) => {
        const stream = acceptExec()
        const command = info.command
        const fake = fakeExec(command)

        if (fake) {
          stream.write(fake.out)
          stream.exit(fake.code)
          stream.end()
          return
        }

        // 写类命令：用本地 shell 执行，验证写入确实发生
        exec(command, { timeout: 20000 }, (err, stdout, stderr) => {
          if (stdout) stream.write(stdout)
          if (stderr) stream.stderr.write(stderr)
          stream.exit(err ? (err.code ?? 1) : 0)
          stream.end()
        })
      })
    })
  })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`SSH test server listening on 127.0.0.1:${PORT}`)
  console.log(`  user: ${USER}  pass: ${PASS}`)
})

process.on('SIGTERM', () => {
  server.close()
  process.exit(0)
})
