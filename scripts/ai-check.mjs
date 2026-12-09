import { _electron as electron } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const appDir = 'D:/H StackPie'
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
await win.waitForTimeout(1000)

const errors = []
win.on('pageerror', (e) => errors.push(e.message))

// 监听主进程推给渲染层的 AI 事件
const events = await win.evaluate(async () => {
  await window.api.settings.update({ anthropicApiKey: 'sk-ant-invalid-test-key' })
  const received = []
  const off = window.api.ai.onEvent((ev) => {
    received.push({ type: ev.type, error: ev.error ?? null, hasText: Boolean(ev.text) })
  })
  const done = new Promise((resolve) => {
    const timer = setInterval(() => {
      if (received.some((e) => e.type === 'error' || e.type === 'done')) {
        clearInterval(timer)
        resolve(true)
      }
    }, 100)
    setTimeout(() => {
      clearInterval(timer)
      resolve(false)
    }, 20000)
  })
  window.api.ai.run({
    requestId: 'test-1',
    action: 'generate-sql',
    prompt: '列出所有表',
    dbType: 'sqlite',
    database: 'x',
    schemaDdl: 'CREATE TABLE t(id INTEGER);'
  })
  await done
  off()
  return received
})

console.log('AI EVENTS:', JSON.stringify(events))
console.log('PAGE ERRORS:', JSON.stringify(errors))

// 检查界面错误提示是否渲染（无 Key 警告已消失，因为写了假 key）
await win.reload()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(1200)
const warn = await win.evaluate(() => document.querySelector('.ai-warn')?.textContent?.trim() ?? 'none')
console.log('WARN (after fake key):', warn)

await app.close()
