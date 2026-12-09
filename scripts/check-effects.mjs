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

// 1. 查询运行时的流光
await win.click('.editor-actions .btn:has-text("SQL")')
await win.waitForTimeout(400)
await win.click('.sql-editor .cm-content')
// 用一条耗时查询，确保能捕获运行中的状态
await win.keyboard.type(
  'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<3000000) SELECT count(*) FROM c'
)
await win.waitForTimeout(200)
await win.keyboard.press('Control+Enter')

// 轮询等待 running 状态出现，最多 3 秒
const during = await win.evaluate(async () => {
  const deadline = Date.now() + 3000
  while (Date.now() < deadline) {
    if (document.querySelector('.query-view > .border-beam')) break
    await new Promise((r) => setTimeout(r, 25))
  }
  const beam = document.querySelector('.query-view > .border-beam')
  const thinking = document.querySelector('.thinking-dots')
  const cs = beam ? getComputedStyle(beam) : null
  return {
    beamPresent: Boolean(beam),
    beamAnimation: cs?.animationName,
    beamDuration: cs?.animationDuration,
    thinkingPresent: Boolean(thinking),
    resultText: document.querySelector('.result-empty')?.textContent?.trim()
  }
})
console.log('DURING RUN:', JSON.stringify(during, null, 1))
await win.screenshot({ path: path.join(shotDir, '70-running.png'), timeout: 8000 }).catch(() => undefined)

await win.waitForTimeout(2000)
const after = await win.evaluate(() => ({
  beamGone: !document.querySelector('.query-view > .border-beam'),
  thinkingGone: !document.querySelector('.thinking-dots'),
  rows: document.querySelectorAll('.grid tbody tr').length
}))
console.log('AFTER RUN:', JSON.stringify(after))

// 2. 服务器指标数字动画
await win.click('.seg-nav button:nth-child(2)')
await win.waitForTimeout(3000)
const metric = await win.evaluate(() => ({
  procText: [...document.querySelectorAll('.metric-card')].find((c) =>
    c.textContent?.includes('进程数')
  )?.querySelector('.metric-value')?.textContent?.trim(),
  cards: document.querySelectorAll('.metric-card').length
}))
console.log('METRIC:', JSON.stringify(metric))
await win.screenshot({ path: path.join(shotDir, '71-metrics.png'), timeout: 8000 }).catch(() => undefined)

// 3. AI 面板忙碌态流光 + 三点呼吸
await win.click('.foot-btn:has-text("智能体")')
await win.waitForTimeout(700)
const aiIdle = await win.evaluate(() => ({
  panelPos: getComputedStyle(document.querySelector('.ai-panel')).position,
  beam: Boolean(document.querySelector('.ai-panel > .border-beam')),
  examples: document.querySelectorAll('.ai-example').length
}))
console.log('AI IDLE:', JSON.stringify(aiIdle))

// 点击示例填入并发送（无 Key 时不会真的跑，但能看到按钮状态）
await win.click('.ai-example')
await win.waitForTimeout(300)
const filled = await win.evaluate(() => ({
  input: document.querySelector('.ai-input textarea')?.value?.slice(0, 40),
  sendDisabled: document.querySelector('.ai-input button.btn.primary')?.hasAttribute('disabled')
}))
console.log('AI FILLED:', JSON.stringify(filled))
await win.screenshot({ path: path.join(shotDir, '72-ai-filled.png'), timeout: 8000 }).catch(() => undefined)

// 4. 检查 reduced-motion 支持
const motion = await win.evaluate(() => {
  const beam = document.querySelector('.border-beam')
  return { hasBeamRule: Boolean([...document.styleSheets].some((s) => {
    try { return [...s.cssRules].some((r) => r.cssText?.includes('prefers-reduced-motion')) } catch { return false }
  })) }
})
console.log('MOTION SUPPORT:', JSON.stringify(motion))

console.log('PAGE ERRORS:', JSON.stringify(errors))
await app.close()
