// 保存设置并读回，确认多供应商字段与推理强度落库
import { _electron as electron } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const storePath = join(process.env.APPDATA || '', 'HStackPie', 'hstackpie-store.json')
const before = JSON.parse(readFileSync(storePath, 'utf8'))
const beforeSettings = before.settings
console.log('before:', JSON.stringify(beforeSettings))

const app = await electron.launch({ args: ['.'], cwd: process.cwd() })
const win = await app.firstWindow()
await win.waitForSelector('#root', { timeout: 30000 })
await win.waitForTimeout(1200)

await win.evaluate(() => {
  const gear = [...document.querySelectorAll('button')].find((b) =>
    ((b.getAttribute('title') || '') + (b.getAttribute('aria-label') || '')).includes('设置')
  )
  gear?.click()
})
await win.waitForTimeout(600)

await win.evaluate(() => {
  ;[...document.querySelectorAll('.seg-btn')].find((b) => b.textContent?.includes('OpenAI'))?.click()
})
await win.waitForTimeout(300)

// 填 key / 选 DeepSeek / 拖到 xhigh
await win.evaluate(() => {
  const inputs = [...document.querySelectorAll('.settings-block .field input')]
  const key = inputs.find((i) => i.placeholder?.includes('sk-'))
  const setVal = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    setter.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  if (key) setVal(key, 'sk-test-123')
  const chip = [...document.querySelectorAll('.preset-chips .chip')].find(
    (c) => c.textContent === 'Kimi'
  )
  chip?.click()
})
await win.waitForTimeout(300)

await win.evaluate(() => document.querySelector('.ge-hit')?.focus())
for (let i = 0; i < 4; i += 1) {
  await win.keyboard.press('ArrowRight')
  await win.waitForTimeout(110)
}

await win.evaluate(() => {
  const save = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === '保存')
  save?.click()
})
await win.waitForTimeout(900)

const after = JSON.parse(readFileSync(storePath, 'utf8'))
const s = after.settings
console.log('after :', JSON.stringify(s))
console.log('checks:', {
  provider: s.aiProvider,
  openaiKey: s.openaiApiKey,
  baseUrl: s.openaiBaseUrl,
  model: s.aiModel,
  effort: s.aiEffort
})

await app.close()

// 主进程退出后再还原，避免覆盖
writeFileSync(storePath, JSON.stringify(before, null, 2), 'utf8')
console.log('restored original settings')
