import { _electron as electron } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const appDir = 'D:/H StackPie'
const shotDir = path.join(appDir, 'shots')
fs.mkdirSync(shotDir, { recursive: true })
const storePath = path.join(process.env.APPDATA, 'HStackPie', 'hstackpie-store.json')
if (!fs.existsSync(storePath)) {
  console.log('STORE MISSING — 请先跑 e2e-server.mjs 生成测试数据')
  process.exit(1)
}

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

// 确保演示库有表（上一次 E2E 可能清空过）
await win.evaluate(async () => {
  const conns = await window.api.connections.list()
  const c = conns.find((x) => x.type === 'sqlite')
  if (!c) return
  const tables = await window.api.db.tables(c.id).catch(() => [])
  if (tables.length > 0) return
  await window.api.db.query('seed', c.id, `
CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE, city TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE products(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, price REAL, stock INTEGER, category TEXT);
CREATE TABLE orders(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), product_id INTEGER NOT NULL REFERENCES products(id), qty INTEGER, amount REAL, status TEXT, created_at TEXT DEFAULT (datetime('now')));
INSERT INTO users(name,email,city) VALUES ('张三','zs@example.com','北京'),('李四','ls@example.com','上海'),('王五','ww@example.com','广州');
INSERT INTO products(title,price,stock,category) VALUES ('机械键盘',399,42,'外设'),('人体工学椅',1299,12,'家具'),('显示器支架',259,88,'外设');
INSERT INTO orders(user_id,product_id,qty,amount,status) VALUES (1,1,1,399,'paid'),(2,2,1,1299,'pending'),(3,3,2,518,'paid');
`).catch(() => undefined)
})
await win.reload()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(1800)

// 1. 数据库维度
await win.screenshot({ path: path.join(shotDir, '30-db-pane.png') , timeout: 8000 })
const dbState = await win.evaluate(() => ({
  segs: [...document.querySelectorAll('.seg-nav button')].map((b) => ({
    text: b.textContent?.replace(/\s+/g, ' ').trim(),
    on: b.classList.contains('on')
  })),
  topbar: document.querySelector('.topbar-title')?.textContent?.replace(/\s+/g, ' ').trim(),
  conns: document.querySelectorAll('.conn-item').length,
  tables: document.querySelectorAll('.schema-item').length,
  serverCards: document.querySelectorAll('.server-card').length,
  tabs: [...document.querySelectorAll('.tab')].map((t) => t.textContent?.replace(/\s+/g, ' ').trim())
}))
console.log('DB PANE:', JSON.stringify(dbState, null, 1))

// 2. 切到服务器维度
await win.click('.seg-nav button:nth-child(2)')
await win.waitForTimeout(400)
const serverPane = await win.evaluate(() => ({
  cards: [...document.querySelectorAll('.server-card')].map((c) => ({
    name: c.querySelector('.server-name')?.textContent?.trim(),
    addr: c.querySelector('.server-addr')?.textContent?.trim(),
    linked: [...c.querySelectorAll('.linked-chip')].map((l) => l.textContent?.trim()),
    dot: c.querySelector('.status-dot')?.className
  })),
  schemas: document.querySelectorAll('.schema-item').length,
  conns: document.querySelectorAll('.conn-item').length
}))
console.log('SERVER PANE:', JSON.stringify(serverPane, null, 1))
await win.screenshot({ path: path.join(shotDir, '31-server-pane.png') , timeout: 8000 })

// 3. 打开服务器控制台
await win.click('.server-card')
await win.waitForTimeout(2500)
const consoleState = await win.evaluate(() => {
  const panel = document.querySelector('.metrics-panel')
  const term = document.querySelector('.sc-terminal')
  return {
    topbar: document.querySelector('.topbar-title')?.textContent?.replace(/\s+/g, ' ').trim(),
    metricsWidth: panel?.getBoundingClientRect().width,
    terminalWidth: term?.getBoundingClientRect().width,
    metricsCount: document.querySelectorAll('.metric-card').length,
    title: document.querySelector('.metrics-title')?.textContent?.trim(),
    tabs: [...document.querySelectorAll('.tab')].map((t) => ({
      text: t.textContent?.replace(/\s+/g, ' ').trim(),
      active: t.classList.contains('active')
    }))
  }
})
console.log('SERVER CONSOLE:', JSON.stringify(consoleState, null, 1))
await win.screenshot({ path: path.join(shotDir, '32-server-console.png') , timeout: 8000 })

// 4. 跑一条命令
await win.click('.sc-quick .chip:has-text("磁盘")')
await win.waitForTimeout(2000)
const cmd = await win.evaluate(() => ({
  cmd: document.querySelector('.sc-cmd')?.textContent?.trim(),
  out: document.querySelector('.sc-out')?.textContent?.slice(0, 100),
  meta: document.querySelector('.sc-meta')?.textContent?.replace(/\s+/g, ' ').trim()
}))
console.log('COMMAND:', JSON.stringify(cmd))
await win.screenshot({ path: path.join(shotDir, '33-command.png') , timeout: 8000 })

// 5. 打开 AI 面板
await win.click('.foot-btn:has-text("智能体")')
await win.waitForTimeout(800)
const ai = await win.evaluate(() => ({
  scope: document.querySelector('.ai-scope')?.textContent?.replace(/\s+/g, ' ').trim(),
  chips: [...document.querySelectorAll('.ai-quick .chip')].map((c) => c.textContent?.trim())
}))
console.log('AI:', JSON.stringify(ai))
await win.screenshot({ path: path.join(shotDir, '34-ai.png') , timeout: 8000 })

// 6. 切回数据库维度
await win.click('.seg-nav button:nth-child(1)')
await win.waitForTimeout(400)
const back = await win.evaluate(() => ({
  topbar: document.querySelector('.topbar-title')?.textContent?.replace(/\s+/g, ' ').trim(),
  segOn: document.querySelector('.seg-nav button.on')?.textContent?.replace(/\s+/g, ' ').trim()
}))
console.log('BACK TO DB:', JSON.stringify(back))

// 7. 折叠侧栏
await win.click('.sidebar-head-actions .icon-btn')
await win.waitForTimeout(350)
const collapsed = await win.evaluate(() => ({
  rail: Boolean(document.querySelector('.sidebar.collapsed .rail')),
  width: document.querySelector('.sidebar')?.getBoundingClientRect().width
}))
console.log('COLLAPSED:', JSON.stringify(collapsed))
await win.screenshot({ path: path.join(shotDir, '35-collapsed.png') , timeout: 8000 })

console.log('PAGE ERRORS:', JSON.stringify(errors))
await app.close()
