import { _electron as electron } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const appDir = 'D:/H StackPie'
const shotDir = path.join(appDir, 'shots')
fs.mkdirSync(shotDir, { recursive: true })
const storePath = path.join(process.env.APPDATA, 'HStackPie', 'hstackpie-store.json')
fs.rmSync(storePath, { force: true })

const app = await electron.launch({
  executablePath: path.join(appDir, 'node_modules/electron/dist/electron.exe'),
  args: ['.'],
  cwd: appDir,
  timeout: 60000
})
const win = await app.firstWindow()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(1200)
const errors = []
win.on('pageerror', (e) => errors.push(e.message))

// 通过 IPC 注册两台测试服务器（指向本地测试 SSH 服务）
const setup = await win.evaluate(async () => {
  for (const [idx, name] of ['生产 Web 机', '测试数据库机'].entries()) {
    await window.api.servers.save({
      id: `srv${idx}`,
      name,
      host: '127.0.0.1',
      port: 2222,
      username: 'testuser',
      authType: 'password',
      password: 'testpass',
      createdAt: Date.now()
    })
  }
  return await window.api.servers.list()
})
console.log('SERVERS:', setup.map((s) => s.name).join(', '))

await win.reload()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(1500)

// 切到「服务器」维度
await win.click('.seg-nav button:nth-child(2)')
await win.waitForTimeout(400)

// 点击第一台服务器
const clicked = await win.evaluate(() => {
  const el = [...document.querySelectorAll('.server-card')].find((n) =>
    n.textContent?.includes('生产 Web 机')
  )
  el?.click()
  return Boolean(el)
})
console.log('SERVER CLICKED:', clicked)
await win.waitForTimeout(2500)

const consoleState = await win.evaluate(() => ({
  hasConsole: Boolean(document.querySelector('.server-console')),
  topbar: document.querySelector('.topbar-title')?.textContent?.replace(/\s+/g, ' ').trim(),
  metrics: [...document.querySelectorAll('.metric-card')].map((c) => ({
    label: c.querySelector('.metric-label')?.textContent?.trim(),
    value: c.querySelector('.metric-value')?.textContent?.trim()
  })),
  meta: document.querySelector('.metrics-meta')?.textContent?.replace(/\s+/g, ' ').trim(),
  procs: [...document.querySelectorAll('.proc-row')].map((r) =>
    r.textContent?.replace(/\s+/g, ' ').trim()
  )
}))
console.log('CONSOLE:', JSON.stringify(consoleState, null, 1))
await win.screenshot({ path: path.join(shotDir, '20-server-console.png') , timeout: 8000 })

// 执行一条命令（从空态卡片里点）
await win.click('.sc-start-card:has-text("磁盘空间")')
await win.waitForTimeout(2000)
const cmdResult = await win.evaluate(() => {
  const block = document.querySelector('.sc-block')
  return {
    cmd: block?.querySelector('.sc-cmd')?.textContent?.trim(),
    out: block?.querySelector('.sc-out')?.textContent?.slice(0, 160),
    meta: block?.querySelector('.sc-meta')?.textContent?.replace(/\s+/g, ' ').trim()
  }
})
console.log('COMMAND RESULT:', JSON.stringify(cmdResult, null, 1))
await win.screenshot({ path: path.join(shotDir, '21-command.png') , timeout: 8000 })

// 切到第二台服务器，确认指标跟着切换
await win.evaluate(() => {
  const el = [...document.querySelectorAll('.server-card')].find((n) =>
    n.textContent?.includes('测试数据库机')
  )
  el?.click()
})
await win.waitForTimeout(2500)
const sw = await win.evaluate(() => ({
  topbar: document.querySelector('.topbar-title')?.textContent?.replace(/\s+/g, ' ').trim(),
  cmdCleared: document.querySelectorAll('.sc-block').length
}))
console.log('SWITCHED:', JSON.stringify(sw))
await win.screenshot({ path: path.join(shotDir, '22-second-server.png') , timeout: 8000 })

// AI 面板服务器上下文
await win.click('.foot-btn:has-text("智能体")')
await win.waitForTimeout(700)
const aiState = await win.evaluate(() => ({
  scope: document.querySelector('.ai-scope')?.textContent?.replace(/\s+/g, ' ').trim(),
  chips: [...document.querySelectorAll('.ai-quick .chip')].map((c) => c.textContent?.trim())
}))
console.log('AI PANEL:', JSON.stringify(aiState))
await win.screenshot({ path: path.join(shotDir, '23-ai-server.png') , timeout: 8000 })

console.log('PAGE ERRORS:', JSON.stringify(errors))
await app.close()
