// 服务器指标自动刷新：打开第一台服务器，等两轮，确认时间戳在变、请求不会叠加
// 只读：只采集指标；结束后恢复设置文件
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
  await win.click('.seg-nav button:nth-child(2)')
  const cards = await win.locator('.server-card').count()
  if (cards === 0) {
    console.log('SKIP 没有服务器')
  } else {
    await win.locator('.server-card').first().click()
    await win.waitForSelector('.sc-live', { timeout: 30000 })
    const t1 = await win.locator('.sc-live').innerText()
    await win.waitForTimeout(6500)
    const t2 = await win.locator('.sc-live').innerText()
    await win.waitForTimeout(5500)
    const t3 = await win.locator('.sc-live').innerText()
    check('5 秒内自动更新', t1 !== t2 && t2 !== t3, `${t1} → ${t2} → ${t3}`)
    check('后台刷新不转圈', (await win.locator('.server-console-head .spin').count()) === 0)
    const panel = await win.locator('.metrics-panel').boundingBox()
    const head = await win.locator('.server-console-head').boundingBox()
    await win.screenshot({
      path: 'release/live-metrics.png',
      clip: { x: panel.x, y: head.y, width: head.x + head.width - panel.x, height: panel.height + head.height }
    })
  }
} finally {
  await app.close()
  if (original) writeFileSync(storePath, original)
  else rmSync(storePath, { force: true })
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
