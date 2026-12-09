// 密码 / API Key 加密保存：启动后文件里不应再有明文，应用仍能连上数据库和服务器
// 不打印任何密码；失败时把设置文件恢复原样，成功时保留加密后的文件
import { _electron as electron } from 'playwright'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const storePath = join(process.env.APPDATA || '', 'HStackPie', 'hstackpie-store.json')
const original = existsSync(storePath) ? readFileSync(storePath) : null
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}

// 列出文件里每个密码/Key 字段是否已加密（只输出字段位置和真假）
function fileSecrets() {
  const s = JSON.parse(readFileSync(storePath, 'utf-8'))
  const out = []
  const add = (where, v) => v && out.push({ where, enc: String(v).startsWith('enc:v1:') })
  for (const [i, x] of (s.servers ?? []).entries())
    for (const k of ['password', 'privateKey', 'passphrase']) add(`servers[${i}].${k}`, x[k])
  for (const [i, x] of (s.connections ?? []).entries()) add(`connections[${i}].password`, x.password)
  for (const k of ['anthropicApiKey', 'openaiApiKey']) add(`settings.${k}`, s.settings?.[k])
  return out
}

async function launchAndCheck(label) {
  const app = await electron.launch({ args: ['.'], cwd: process.cwd() })
  const win = await app.firstWindow()
  try {
    await win.waitForSelector('#root', { timeout: 30000 })
    await win.waitForTimeout(1500)
    const r = await win.evaluate(async () => {
      const conns = await window.api.connections.list()
      const servers = await window.api.servers.list()
      const settings = await window.api.settings.get()
      const plainInApp =
        conns.every((c) => !c.password || !c.password.startsWith('enc:')) &&
        servers.every((s) => !s.password || !s.password.startsWith('enc:')) &&
        !String(settings.openaiApiKey ?? '').startsWith('enc:') &&
        !String(settings.anthropicApiKey ?? '').startsWith('enc:')
      const db = conns[0] ? await window.api.connections.test(conns[0].id) : null
      let ssh = null
      if (servers[0]) {
        try {
          await window.api.server.connect(servers[0].id)
          ssh = true
        } catch {
          ssh = false
        }
      }
      return { plainInApp, dbOk: db ? db.ok : null, ssh }
    })
    check(`${label}：应用内拿到的是可用的明文`, r.plainInApp)
    if (r.dbOk !== null) check(`${label}：数据库能连上`, r.dbOk)
    if (r.ssh !== null) check(`${label}：SSH 服务器能连上`, r.ssh)
  } finally {
    await app.close()
  }
}

try {
  const before = fileSecrets()
  console.log('INFO 启动前：', before.filter((x) => !x.enc).length, '个明文字段 /', before.length)
  await launchAndCheck('第一次启动')
  const after = fileSecrets()
  check('文件里没有明文密码/Key', after.length > 0 && after.every((x) => x.enc), JSON.stringify(after))
  const raw = readFileSync(storePath, 'utf-8')
  check('文件仍是合法 JSON 且没有临时文件残留', !existsSync(storePath + '.tmp') && raw.trim().startsWith('{'))
  await launchAndCheck('再次启动（从密文读取）')
} catch (err) {
  console.log('ERROR', err instanceof Error ? err.message : String(err))
  results.push(false)
}

const failed = results.filter((r) => !r).length
if (failed && original) {
  writeFileSync(storePath, original)
  console.log('已恢复原设置文件')
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
