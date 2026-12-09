import { _electron as electron } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const appDir = 'D:/H StackPie'
const shotDir = path.join(appDir, 'shots')
const dbPath = path.join(appDir, 'tmp-demo.db')
fs.mkdirSync(shotDir, { recursive: true })
for (const f of [dbPath, dbPath + '-wal', dbPath + '-shm']) fs.rmSync(f, { force: true })
fs.rmSync(path.join(process.env.APPDATA, 'HStackPie', 'hstackpie-store.json'), { force: true })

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
win.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
win.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`))

const setup = await win.evaluate(async (dbPath) => {
  const conn = {
    id: 'demo',
    name: '示例电商库',
    type: 'sqlite',
    host: '', port: 0, username: '',
    database: dbPath,
    color: '#45c46b',
    createdAt: Date.now()
  }
  await window.api.connections.save(conn)
  await window.api.db.query('setup', conn.id, `
CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE, city TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE products(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, price REAL, stock INTEGER, category TEXT);
CREATE TABLE orders(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id), product_id INTEGER NOT NULL REFERENCES products(id), qty INTEGER, amount REAL, status TEXT, created_at TEXT DEFAULT (datetime('now')));
INSERT INTO users(name,email,city) VALUES ('张三','zs@example.com','北京'),('李四','ls@example.com','上海'),('王五','ww@example.com','广州'),('赵六','zl@example.com','深圳'),('钱七','qq@example.com','杭州');
INSERT INTO products(title,price,stock,category) VALUES ('机械键盘',399,42,'外设'),('人体工学椅',1299,12,'家具'),('显示器支架',259,88,'外设'),('降噪耳机',899,25,'音频');
INSERT INTO orders(user_id,product_id,qty,amount,status) VALUES
 (1,1,1,399,'paid'),(1,3,2,518,'paid'),(2,2,1,1299,'pending'),
 (3,4,1,899,'paid'),(4,1,2,798,'refunded'),(5,3,1,259,'paid'),(2,1,1,399,'paid');
`)
  const tables = await window.api.db.tables(conn.id)
  const data = await window.api.db.tableData(conn.id, { table: 'orders', limit: 50, offset: 0 })
  const upd = await window.api.db.updateRow(conn.id, {
    table: 'orders', primaryKey: { id: 3 }, changes: { status: 'shipped' }
  })
  const after = await window.api.db.query('v', conn.id, 'SELECT status FROM orders WHERE id=3')
  return { tables, data, upd, after: after.sets[0].rows }
}, dbPath)

console.log('TABLES:', setup.tables.map((t) => t.name).join(','))
console.log('TABLE DATA:', setup.data.total, 'rows, cols:', setup.data.columns.length, 'pk:', setup.data.primaryKeys.join(','))
console.log('UPDATE affected:', setup.upd, '→', JSON.stringify(setup.after))

await win.reload()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(1600)
await win.screenshot({ path: path.join(shotDir, '10-home.png') , timeout: 8000 })

// 选中连接
await win.evaluate(() => {
  const el = [...document.querySelectorAll('.conn-item')].find((n) => n.textContent?.includes('示例电商库'))
  el?.click()
})
await win.waitForTimeout(1200)

// 展开表结构
const toggled = await win.evaluate(() => {
  const items = [...document.querySelectorAll('.schema-toggle')]
  const t = items.find((n) => n.textContent?.includes('orders'))
  t?.click()
  return Boolean(t)
})
await win.waitForTimeout(700)

// 编辑器运行一条查询（SQL 编辑器默认折叠，先展开）
await win.click('.editor-actions .btn:has-text("SQL")')
await win.waitForTimeout(400)
await win.click('.sql-editor .cm-content')
await win.keyboard.type(
  `SELECT u.name AS 客户, COUNT(o.id) AS 订单数, SUM(o.amount) AS 总额 FROM users u JOIN orders o ON o.user_id=u.id WHERE o.status='paid' GROUP BY u.id ORDER BY 总额 DESC;`
)
await win.waitForTimeout(200)
await win.click('button:has-text("运行")')
await win.waitForTimeout(1600)

const q = await win.evaluate(() => ({
  heads: [...document.querySelectorAll('.grid thead th')].map((t) => t.textContent?.trim()),
  rows: [...document.querySelectorAll('.grid tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim())
  )
}))
console.log('QUERY HEADS:', JSON.stringify(q.heads))
console.log('QUERY ROWS:', JSON.stringify(q.rows))
await win.screenshot({ path: path.join(shotDir, '11-query.png') , timeout: 8000 })

// 打开表数据浏览
await win.evaluate(() => {
  const row = [...document.querySelectorAll('.schema-row')].find((n) => n.textContent?.includes('orders'))
  const btn = row?.querySelector('button[title="浏览数据"]')
  btn?.click()
})
await win.waitForTimeout(1500)
const d = await win.evaluate(() => ({
  title: document.querySelector('.tab.active')?.textContent?.trim(),
  foot: document.querySelector('.grid-foot')?.textContent?.trim(),
  rows: document.querySelectorAll('.grid tbody tr').length
}))
console.log('DATA VIEW:', JSON.stringify(d))
await win.screenshot({ path: path.join(shotDir, '12-table-data.png') , timeout: 8000 })

// 命令面板
await win.keyboard.press('Control+K')
await win.waitForTimeout(500)
await win.keyboard.type('打开表')
await win.waitForTimeout(400)
const cmd = await win.evaluate(() =>
  [...document.querySelectorAll('.cmd-item')].map((n) => n.textContent?.trim())
)
console.log('CMD LIST:', JSON.stringify(cmd))
await win.screenshot({ path: path.join(shotDir, '13-command.png') , timeout: 8000 })
await win.keyboard.press('Escape')
await win.waitForTimeout(300)

// AI 面板
await win.click('.foot-btn:has-text("智能体")')
await win.waitForTimeout(600)
await win.screenshot({ path: path.join(shotDir, '14-ai.png') , timeout: 8000 })

// 历史面板
await win.click('.foot-btn:has-text("历史")')
await win.waitForTimeout(600)
const hist = await win.evaluate(() =>
  [...document.querySelectorAll('.history-item .history-sql')].map((n) => n.textContent?.slice(0, 40))
)
console.log('HISTORY:', JSON.stringify(hist))
await win.screenshot({ path: path.join(shotDir, '15-history.png') , timeout: 8000 })

console.log('ERRORS:', JSON.stringify(errors))
await app.close()
