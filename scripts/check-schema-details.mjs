// 侧栏表结构：单击展开字段并显示注释，双击打开数据页
// 只读：连上第一个连接，读字段、开一个数据页；结束后恢复设置文件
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
try {
  await win.waitForSelector('#root', { timeout: 30000 })
  await win.waitForTimeout(1200)
  await win.click('.conn-item')
  await win.waitForSelector('.schema-toggle', { timeout: 20000 })

  // 找一张有注释的表（最多试 15 张）
  const toggles = win.locator('.schema-toggle')
  const n = Math.min(await toggles.count(), 15)
  let picked = -1
  for (let i = 0; i < n; i++) {
    await toggles.nth(i).click()
    await win.waitForSelector('.col-row', { timeout: 10000 }).catch(() => {})
    await win.waitForTimeout(150)
    if ((await win.locator('.col-comment').count()) > 0) {
      picked = i
      break
    }
    await toggles.nth(i).click() // 收起
  }
  const cols = await win.locator('.col-row').count()
  check('单击展开字段', cols > 0, `${cols} 列`)
  check('显示字段注释', picked >= 0, `${await win.locator('.col-comment').count()} 条`)
  await win.locator('.col-row').first().click()
  const detail = await win.locator('.col-detail').count()
  check('点击字段显示详情', detail === 1, await win.locator('.col-detail').first().innerText().catch(() => ''))
  await win.waitForSelector('table.grid thead th', { timeout: 10000 })
  await win.waitForTimeout(500)
  const headCols = async () => (await win.locator('table.grid thead th:not(.rownum)').count())
  const firstCol = (await win.locator('.col-row .col-name').first().innerText()).replace('🔑', '').trim()
  const oneCol = await headCols()
  const chip = await win.locator('.only-col-chip').innerText().catch(() => '')
  check('右侧只显示这一列', oneCol === 1 && chip.includes(firstCol), `${oneCol} 列, chip: ${chip}`)
  await win.screenshot({ path: 'release/only-column.png' })
  await win.locator('.col-row').first().click()
  check('再点一次收起', (await win.locator('.col-detail').count()) === 0)
  await win.waitForTimeout(300)
  const allCols = await headCols()
  check('再点一次恢复全部列', allCols > 1 && (await win.locator('.only-col-chip').count()) === 0, `${allCols} 列`)

  const target = picked >= 0 ? picked : 0
  const sidebar = await win.locator('.schema-section').boundingBox()
  await win.screenshot({ path: 'release/schema-details.png', clip: sidebar })

  const name = (await toggles.nth(target).locator('.schema-name').innerText()).trim()
  await toggles.nth(target).dblclick()
  await win.waitForTimeout(1500)
  const activeTab = (await win.locator('.tab.active').first().innerText().catch(() => '')).trim()
  check('双击打开数据页', activeTab.includes(name), `active tab: ${activeTab}`)
  check('双击表名显示全部列', (await win.locator('.only-col-chip').count()) === 0)

  // 注释被存成问号的表：列表里不显示乱码，详情里说明原因
  await win.fill('.schema-search', 'pm_ai_kb_doc')
  await win.waitForTimeout(300)
  const kb = win.locator('.schema-toggle', { hasText: /^pm_ai_kb_doc$/ })
  if ((await kb.count()) > 0) {
    if ((await win.locator('.col-row').count()) === 0) await kb.first().click()
    await win.waitForSelector('.col-row', { timeout: 10000 })
    const shown = await win.locator('.col-comment').allInnerTexts()
    check('列表里不显示问号注释', shown.every((t) => !/\?{2,}/.test(t)), JSON.stringify(shown))
    await win.locator('.col-row', { hasText: /^version/ }).first().click()
    check('详情里说明注释已损坏', (await win.locator('.col-detail-warn').count()) === 1)
    const box = await win.locator('.schema-section').boundingBox()
    await win.screenshot({ path: 'release/field-detail.png', clip: box })
  } else {
    console.log('SKIP pm_ai_kb_doc not found')
  }
  await win.fill('.schema-search', '')
} finally {
  await app.close()
  if (original) writeFileSync(storePath, original)
  else rmSync(storePath, { force: true })
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
