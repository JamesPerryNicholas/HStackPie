// 推理强度弹层：固定 340px 宽、右对齐输入框，并截图供目测
// 只打开弹层不拖动；结束后恢复设置文件
import { _electron as electron } from 'playwright'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const storePath = join(process.env.APPDATA || '', 'HStackPie', 'hstackpie-store.json')
const original = existsSync(storePath) ? readFileSync(storePath) : null

const app = await electron.launch({ args: ['.'], cwd: process.cwd() })
const win = await app.firstWindow()
let ok = true
try {
  await win.waitForSelector('#root', { timeout: 30000 })
  await win.waitForTimeout(1200)
  // 用大窗口测，确认面板变宽时弹层不会跟着变大
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1900, 1150))
  await win.waitForTimeout(400)
  if ((await win.locator('.ai-panel').count()) === 0) {
    await win.keyboard.press('Control+Shift+I')
    await win.waitForSelector('.ai-panel', { timeout: 5000 })
  }
  await win.click('.effort-trigger')
  await win.waitForSelector('.effort-pop .ge-card')
  await win.waitForTimeout(600)
  const m = await win.evaluate(() => {
    const r = (sel) => document.querySelector(sel).getBoundingClientRect()
    const card = r('.effort-pop .ge-card')
    const box = r('.ai-input-box')
    const px = (sel) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize)
    const scale = card.width / 440
    return {
      card: { left: card.left, right: card.right, top: card.top, bottom: card.bottom, h: card.height },
      box: { left: box.left, right: box.right, top: box.top },
      titlePx: +(px('.ge-title') * scale).toFixed(1),
      hintPx: +(px('.ge-hint') * scale).toFixed(1)
    }
  })
  console.log(JSON.stringify(m))
  const w = m.card.right - m.card.left
  const widthOk = Math.abs(w - 340) < 2 && Math.abs(m.card.right - m.box.right) < 1.5
  const gapOk = m.card.bottom <= m.box.top
  console.log(widthOk ? 'PASS' : 'FAIL', 'card is 340px and right-aligned', w.toFixed(1))
  console.log(gapOk ? 'PASS' : 'FAIL', 'card sits above input box')
  ok = widthOk && gapOk
  const clip = { x: m.box.left - 20, y: m.card.top - 20, width: m.box.right - m.box.left + 40, height: m.box.top - m.card.top + 140 }
  await win.screenshot({ path: 'release/effort-pop.png', clip })
} finally {
  await app.close()
  if (original) writeFileSync(storePath, original)
  else rmSync(storePath, { force: true })
}
process.exit(ok ? 0 : 1)
