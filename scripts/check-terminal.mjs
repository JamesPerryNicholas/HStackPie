// 交互终端：只读模式不给开；允许写操作后能实时交互（cd 保留、中文、top、Ctrl+C、切页不断）
// 只跑无害命令（cd /tmp、pwd、echo、top、sleep）；结束后恢复设置文件
import { _electron as electron } from 'playwright'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const storePath = join(process.env.APPDATA || '', 'HStackPie', 'hstackpie-store.json')
const original = existsSync(storePath) ? readFileSync(storePath) : null

const app = await electron.launch({ args: ['.'], cwd: process.cwd() })
const win = await app.firstWindow()
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}
const screen = () => win.locator('.sc-xterm .xterm-rows').innerText()
const waitScreen = async (re, ms = 8000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const t = await screen().catch(() => '')
    if (re.test(t)) return t
    await win.waitForTimeout(150)
  }
  return screen().catch(() => '')
}
const run = async (cmd) => {
  await win.keyboard.type(cmd)
  await win.keyboard.press('Enter')
}
const openServer = async () => {
  await win.waitForSelector('#root', { timeout: 30000 })
  await win.waitForTimeout(1000)
  await win.locator('.sidebar .seg-nav button').nth(1).click()
  await win.locator('.server-card').first().click()
  await win.waitForSelector('.sc-mode', { timeout: 30000 })
}
const setWrite = async (v) => {
  await win.evaluate((on) => window.api.settings.update({ allowWriteCommands: on }), v)
  await win.reload()
}

try {
  await win.waitForSelector('#root', { timeout: 30000 })
  if ((await win.evaluate(() => window.api.servers.list())).length === 0) {
    console.log('SKIP 没有服务器')
  } else {
    await setWrite(false)
    await openServer()
    await win.locator('.sc-mode button', { hasText: '终端' }).click()
    await win.waitForTimeout(500)
    check('只读模式不打开终端', (await win.locator('.sc-xterm').count()) === 0)

    await setWrite(true)
    await openServer()
    const hintCmd = await win.locator('.sc-mode-hint').innerText()
    const head = await win.locator('.server-console-head').boundingBox()
    await win.screenshot({ path: 'release/mode-hint-cmd.png', clip: head })
    await win.locator('.sc-mode button', { hasText: '终端' }).click()
    await win.waitForSelector('.sc-xterm .xterm-rows', { timeout: 20000 })
    const hintTerm = await win.locator('.sc-mode-hint').innerText()
    await win.screenshot({ path: 'release/mode-hint-term.png', clip: head })
    check('切换旁有说明', hintCmd.includes('安全查看') && hintTerm.includes('完整操作'), `${hintCmd} | ${hintTerm}`)
    const first = await waitScreen(/[$#]\s*$/m, 15000)
    check('终端打开并出现提示符', /[$#]/.test(first), JSON.stringify(first.trim().split('\n').slice(-1)[0]))
    await win.locator('.sc-xterm').click()

    await run('cd /tmp')
    await run('pwd')
    check('cd 会保留（像真终端）', /^\/tmp\s*$/m.test(await waitScreen(/^\/tmp\s*$/m)))

    await run('echo 你好终端-$((40+2))')
    check('中文输入输出正常', /你好终端-42/.test(await waitScreen(/你好终端-42/)))

    await run('top')
    const topText = await waitScreen(/load average/i)
    check('top 能实时显示', /load average/i.test(topText))
    await win.keyboard.press('q')
    await win.waitForTimeout(600)

    await run('sleep 30')
    await win.waitForTimeout(600)
    await win.keyboard.press('Control+c')
    await run('echo ctrlc-$((1+1))')
    check('Ctrl+C 能中断', /ctrlc-2/.test(await waitScreen(/ctrlc-2/, 4000)))

    await win.screenshot({ path: 'release/terminal.png' })

    await win.locator('.sc-mode button', { hasText: '命令' }).click()
    await win.waitForTimeout(400)
    await win.locator('.sc-mode button', { hasText: '终端' }).click()
    await win.waitForTimeout(400)
    await win.locator('.sc-xterm').click()
    await run('echo still-$((2+3)) $PWD')
    check('切换页面后会话还在', /still-5 \/tmp/.test(await waitScreen(/still-5 \/tmp/)))
  }
} finally {
  await app.close()
  if (original) writeFileSync(storePath, original)
  else rmSync(storePath, { force: true })
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
