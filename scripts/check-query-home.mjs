import { _electron as electron } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const appDir = 'D:/H StackPie'
const shotDir = path.join(appDir, 'shots')
fs.mkdirSync(shotDir, { recursive: true })

const app = await electron.launch({
  executablePath: path.join(appDir, 'node_modules/electron/dist/electron.exe'),
  args: ['.'],
  cwd: appDir,
  timeout: 60000
})
const win = await app.firstWindow()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(2000)
const errors = []
win.on('pageerror', (e) => errors.push(e.message))

// 先跑一条查询，让"最近查询"有内容
await win.evaluate(() => {
  const ta = document.querySelector('.sql-editor .cm-content')
  ta?.focus()
})
await win.waitForTimeout(200)

// 直接通过 API 执行查询以产生历史
await win.evaluate(async () => {
  const conns = await window.api.connections.list()
  const c = conns[0]
  if (!c) return
  await window.api.db.query('seed1', c.id, 'SELECT * FROM users LIMIT 5')
  await window.api.db.query('seed2', c.id, 'SELECT status, COUNT(*) FROM orders GROUP BY status')
  await window.api.history.list()
})
await win.reload()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(2200)

const state = await win.evaluate(() => {
  const card = document.querySelector('.query-home')
  const r = card?.getBoundingClientRect()
  return {
    hasHome: Boolean(card),
    homeHeight: r ? Math.round(r.height) : 0,
    title: document.querySelector('.qh-title')?.textContent?.replace(/\s+/g, ' ').trim(),
    hint: document.querySelector('.qh-hint')?.textContent?.replace(/\s+/g, ' ').trim(),
    recent: [...document.querySelectorAll('.qh-item')].map((x) =>
      x.textContent?.replace(/\s+/g, ' ').trim().slice(0, 70)
    ),
    tables: [...document.querySelectorAll('.qh-table')].map((x) => x.textContent?.trim()),
    resultArea: (() => {
      const el = document.querySelector('.result-area')
      const rr = el?.getBoundingClientRect()
      return rr ? Math.round(rr.height) : 0
    })()
  }
})
console.log('QUERY HOME:', JSON.stringify(state, null, 1))
await win.screenshot({ path: path.join(shotDir, '40-query-home.png') , timeout: 8000 })

// 点最近查询，应打开新标签
const before = await win.evaluate(() => document.querySelectorAll('.tab').length)
await win.click('.qh-item')
await win.waitForTimeout(900)
const after = await win.evaluate(() => ({
  tabs: document.querySelectorAll('.tab').length,
  activeTabText: document.querySelector('.tab.active')?.textContent?.replace(/\s+/g, ' ').trim(),
  sqlInEditor: document.querySelector('.sql-editor .cm-content')?.textContent?.slice(0, 80)
}))
console.log('CLICK RECENT:', JSON.stringify({ before, ...after }))

// 回到一个空的查询，检查表的快捷入口
await win.evaluate(() => {
  const tabs = [...document.querySelectorAll('.tab')]
  tabs[0]?.click()
})
await win.waitForTimeout(600)
const tableCount = await win.evaluate(() => document.querySelectorAll('.qh-table').length)
await win.click('.qh-table')
await win.waitForTimeout(1600)
const opened = await win.evaluate(() => ({
  centerTab: document.querySelector('.tab.active')?.textContent?.replace(/\s+/g, ' ').trim(),
  hasDataView: Boolean(document.querySelector('.data-table, .grid-wrap'))
}))
console.log('OPEN TABLE FROM HOME:', JSON.stringify({ tableCount, ...opened }))
await win.screenshot({ path: path.join(shotDir, '41-open-table.png') , timeout: 8000 })

console.log('PAGE ERRORS:', JSON.stringify(errors))
await app.close()
