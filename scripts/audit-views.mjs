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

// 1. 数据表格视图
await win.evaluate(async () => {
  const st = window.__store
  if (!st) return
})
await win.evaluate(() => {
  const el = [...document.querySelectorAll('.qh-table')].find((n) => n.textContent?.includes('orders'))
  el?.click()
})
await win.waitForTimeout(2200)
const data = await win.evaluate(() => ({
  rows: document.querySelectorAll('.dg-row, tbody tr').length,
  heads: [...document.querySelectorAll('th')].map((t) => t.textContent?.trim()).slice(0, 10),
  foot: document.querySelector('.grid-foot, .dt-foot')?.textContent?.replace(/\s+/g, ' ').trim()
}))
console.log('DATA VIEW:', JSON.stringify(data))
await win.screenshot({ path: path.join(shotDir, '50-data-view.png') , timeout: 8000 })

// 2. 智能体面板（数据库上下文）
await win.click('.foot-btn:has-text("智能体")')
await win.waitForTimeout(900)
const ai = await win.evaluate(() => ({
  scope: document.querySelector('.ai-scope')?.textContent?.replace(/\s+/g, ' ').trim(),
  empty: document.querySelector('.ai-empty')?.textContent?.replace(/\s+/g, ' ').trim(),
  chips: [...document.querySelectorAll('.ai-quick .chip')].map((c) => c.textContent?.trim()),
  input: document.querySelector('.ai-input textarea, .ai-compose textarea')?.getAttribute('placeholder')
}))
console.log('AI DB:', JSON.stringify(ai, null, 1))
await win.screenshot({ path: path.join(shotDir, '51-ai-db.png') , timeout: 8000 })

// 3. 设置对话框
await win.click('.foot-btn:nth-child(1)')
await win.waitForTimeout(800)
const settings = await win.evaluate(() => ({
  title: document.querySelector('.modal-title, .dialog-title')?.textContent?.trim(),
  rows: [...document.querySelectorAll('.field-label, .setting-row')].map((r) =>
    r.textContent?.replace(/\s+/g, ' ').trim()
  ).slice(0, 12)
}))
console.log('SETTINGS:', JSON.stringify(settings, null, 1))
await win.screenshot({ path: path.join(shotDir, '52-settings.png') , timeout: 8000 })

// 关闭对话框
await win.keyboard.press('Escape')
await win.waitForTimeout(500)

// 4. 命令面板
await win.keyboard.press('Control+k')
await win.waitForTimeout(700)
const palette = await win.evaluate(() => ({
  groups: [...document.querySelectorAll('.menu-label')].map((g) => g.textContent?.trim()),
  items: [...document.querySelectorAll('.cmd-item')].length
}))
console.log('PALETTE:', JSON.stringify(palette))
await win.screenshot({ path: path.join(shotDir, '53-palette.png') , timeout: 8000 })
await win.keyboard.press('Escape')
await win.waitForTimeout(400)

// 5. 查询历史面板
await win.keyboard.press('Control+Shift+H')
await win.waitForTimeout(800)
const history = await win.evaluate(() => ({
  has: Boolean(document.querySelector('.history-panel')),
  items: document.querySelectorAll('.history-item').length
}))
console.log('HISTORY:', JSON.stringify(history))
await win.screenshot({ path: path.join(shotDir, '54-history.png') , timeout: 8000 })

console.log('PAGE ERRORS:', JSON.stringify(errors))
await app.close()
