// 设置窗口：左侧分类可切换、开关可拨动、取消不会保存；每页截图供目测
// 只点「取消」，不保存；结束后恢复设置文件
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
const shot = async (name) => {
  const box = await win.locator('.settings-modal').boundingBox()
  await win.screenshot({ path: `release/settings-${name}.png`, clip: box })
}

try {
  await win.waitForSelector('#root', { timeout: 30000 })
  await win.waitForTimeout(1200)
  const before = await win.evaluate(() => window.api.settings.get())

  await win.click('.sidebar-foot button[title="设置"]')
  await win.waitForSelector('.settings-modal')
  const navs = await win.locator('.settings-nav-item').allInnerTexts()
  check('左侧有 4 个分类', navs.length === 4, navs.join(' / '))
  await win.waitForTimeout(600)
  await shot('ai')
  // 模型下拉不能被裁掉：打开后菜单要完整可见
  await win.locator('.settings-pane').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await win.locator('.model-trigger').click()
  await win.waitForTimeout(250)
  const vis = await win.evaluate(() => {
    const m = document.querySelector('.model-menu')
    if (!m) return { ok: false, why: 'no menu' }
    const r = m.getBoundingClientRect()
    const p = document.querySelector('.settings-pane').getBoundingClientRect()
    const inside = r.top >= p.top - 1 && r.bottom <= p.bottom + 1
    const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 8)
    return { ok: inside && Boolean(hit && m.contains(hit)), up: m.classList.contains('up'), h: Math.round(r.height) }
  })
  check('模型下拉菜单完整显示', vis.ok, JSON.stringify(vis))
  await shot('ai-model-open')
  await win.keyboard.press('Escape')
  if ((await win.locator('.settings-modal').count()) === 0) {
    await win.click('.sidebar-foot button[title="设置"]')
    await win.waitForSelector('.settings-modal')
  }
  const segH = await win.locator('.set-row .seg-btn').first().evaluate((el) => el.getBoundingClientRect().height)
  check('供应商按钮不换行', segH < 30, `${Math.round(segH)}px`)

  for (const [name, label] of [['server', '服务器'], ['editor', '编辑器'], ['about', '关于']]) {
    await win.locator('.settings-nav-item', { hasText: label }).click()
    await win.waitForTimeout(250)
    const title = await win.locator('.settings-header h3').innerText()
    check(`切换到「${label}」`, title === label)
    await shot(name)
  }

  await win.locator('.settings-nav-item', { hasText: '服务器' }).click()
  const sw = win.locator('.switch')
  const was = await sw.getAttribute('aria-checked')
  await sw.click()
  const now = await sw.getAttribute('aria-checked')
  check('开关可以拨动', was !== now, `${was} → ${now}`)
  await shot('server-toggled')

  await win.locator('.settings-modal .btn', { hasText: '取消' }).click()
  await win.waitForTimeout(300)
  const after = await win.evaluate(() => window.api.settings.get())
  check('取消不会保存', Boolean(after.allowWriteCommands) === Boolean(before.allowWriteCommands))
  check('窗口已关闭', (await win.locator('.settings-modal').count()) === 0)
} finally {
  await app.close()
  if (original) writeFileSync(storePath, original)
  else rmSync(storePath, { force: true })
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
