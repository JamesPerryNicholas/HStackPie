import { _electron as electron } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const appDir = 'D:/H StackPie'
const dbA = path.join(appDir, 'tmp-a.db')
const dbB = path.join(appDir, 'tmp-b.db')
for (const f of [dbA, dbB]) {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(f + suffix, { force: true })
}
fs.rmSync(path.join(process.env.APPDATA, 'HStackPie', 'hstackpie-store.json'), { force: true })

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

// 两个库：同名表 orders，但列不同 —— 用来验证切换连接后列缓存不会串
await win.evaluate(
  async ({ dbA, dbB }) => {
    await window.api.connections.save({ id: 'A', name: '库A', type: 'sqlite', host: '', port: 0, username: '', database: dbA, createdAt: Date.now() })
    await window.api.connections.save({ id: 'B', name: '库B', type: 'sqlite', host: '', port: 0, username: '', database: dbB, createdAt: Date.now() })
    await window.api.db.query('s1', 'A', 'CREATE TABLE orders(id INTEGER PRIMARY KEY, alpha TEXT, beta TEXT);')
    await window.api.db.query('s2', 'B', 'CREATE TABLE orders(id INTEGER PRIMARY KEY, gamma TEXT, delta TEXT, epsilon TEXT);')
  },
  { dbA, dbB }
)

await win.reload()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(1500)

const clickConn = async (name) => {
  await win.evaluate((n) => {
    const el = [...document.querySelectorAll('.conn-item')].find((x) => x.textContent?.includes(n))
    el?.click()
  }, name)
  await win.waitForTimeout(900)
}
const expandOrders = async () => {
  await win.evaluate(() => {
    const t = [...document.querySelectorAll('.schema-toggle')].find((x) => x.textContent?.includes('orders'))
    t?.click()
  })
  await win.waitForTimeout(800)
}
const readCols = () =>
  win.evaluate(() => [...document.querySelectorAll('.col-row .col-name')].map((n) => n.textContent?.trim()))

await clickConn('库A')
await expandOrders()
const colsA = await readCols()

await clickConn('库B')
const colsAfterSwitchNoExpand = await readCols()
await expandOrders()
const colsB = await readCols()

console.log('库A 列:', JSON.stringify(colsA))
console.log('切到库B（未展开）残留列:', JSON.stringify(colsAfterSwitchNoExpand))
console.log('库B 展开列:', JSON.stringify(colsB))

console.log('PAGE ERRORS:', JSON.stringify(errors))
await app.close()
for (const f of [dbA, dbB]) {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(f + suffix, { force: true })
}
