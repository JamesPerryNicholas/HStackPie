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

// 1. 默认应没有 SQL 编辑器
const initial = await win.evaluate(() => ({
  hasEditor: Boolean(document.querySelector('.sql-editor')),
  hasActions: Boolean(document.querySelector('.editor-actions')),
  hasHome: Boolean(document.querySelector('.query-home'))
}))
console.log('INITIAL:', JSON.stringify(initial))
await win.screenshot({ path: path.join(shotDir, '60-no-sql.png') , timeout: 8000 })

// 2. 展开 SQL
await win.click(".editor-actions .btn:has-text(\"SQL\")")
await win.waitForTimeout(500)
const opened = await win.evaluate(() => ({
  hasEditor: Boolean(document.querySelector('.sql-editor')),
  cmWidth: Math.round(document.querySelector('.sql-editor .cm-editor')?.getBoundingClientRect().width ?? 0)
}))
console.log('SQL OPEN:', JSON.stringify(opened))
await win.screenshot({ path: path.join(shotDir, '61-sql-open.png') , timeout: 8000 })

// 收起
await win.click(".editor-actions .btn:has-text(\"SQL\")")
await win.waitForTimeout(400)

// 3. 跑一条带数值列的聚合查询，然后切图表
await win.evaluate(async () => {
  const conns = await window.api.connections.list()
  const c = conns[0]
  if (!c) return
  await window.api.db.query('seed-a', c.id, 'SELECT * FROM users LIMIT 5')
})
await win.reload()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(2000)

// 用历史里第一条查询运行
// 展开 SQL，输入一条带数值列的聚合查询并运行
await win.click('.editor-actions .btn:has-text("SQL")')
await win.waitForTimeout(500)
await win.click('.sql-editor .cm-content')
await win.waitForTimeout(200)
await win.keyboard.type(
  'SELECT status, COUNT(*) AS cnt, SUM(amount) AS total FROM orders GROUP BY status'
)
await win.waitForTimeout(300)
await win.keyboard.press('Control+Enter')
await win.waitForTimeout(2500)

const withResult = await win.evaluate(() => ({
  switchVisible: Boolean(document.querySelector('.result-switch')),
  chartBtnDisabled: document.querySelectorAll('.seg-btn')[1]?.hasAttribute('disabled'),
  rows: document.querySelectorAll('.grid tbody tr').length
}))
console.log('RESULT:', JSON.stringify(withResult))
await win.screenshot({ path: path.join(shotDir, '62-result.png') , timeout: 8000 })

// 4. 切到图表
await win.click('.seg-btn:has-text("图表")')
await win.waitForTimeout(800)
const chart = await win.evaluate(() => ({
  hasChart: Boolean(document.querySelector('.chart-view')),
  kinds: [...document.querySelectorAll('.chart-kind')].map((k) => ({
    t: k.textContent?.trim(),
    on: k.classList.contains('on')
  })),
  svgPaths: document.querySelectorAll('.chart-svg path').length,
  svgRects: document.querySelectorAll('.chart-svg rect').length,
  meta: document.querySelector('.chart-meta')?.textContent?.trim()
}))
console.log('CHART:', JSON.stringify(chart, null, 1))
await win.screenshot({ path: path.join(shotDir, '63-chart-bar.png') , timeout: 8000 })

// 5. 切折线
await win.click('.chart-kind:has-text("折线")')
await win.waitForTimeout(500)
await win.screenshot({ path: path.join(shotDir, '64-chart-line.png') , timeout: 8000 })

// 6. 切饼图
await win.click('.chart-kind:has-text("占比")')
await win.waitForTimeout(500)
const pie = await win.evaluate(() => ({
  arcs: document.querySelectorAll('.chart-svg path').length
}))
console.log('PIE:', JSON.stringify(pie))
await win.screenshot({ path: path.join(shotDir, '65-chart-pie.png') , timeout: 8000 })

console.log('PAGE ERRORS:', JSON.stringify(errors))
await app.close()
