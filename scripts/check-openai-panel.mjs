// 检查 OpenAI 兼容面板
import { _electron as electron } from 'playwright'
import { mkdirSync } from 'node:fs'

mkdirSync('scripts/shots', { recursive: true })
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

const clicked = await win.evaluate(() => {
  const btn = [...document.querySelectorAll('.seg-btn')].find((b) =>
    b.textContent?.includes('OpenAI')
  )
  btn?.click()
  return Boolean(btn)
})
await win.waitForTimeout(500)
console.log('switched:', clicked)

const panel = await win.evaluate(() => {
  const fields = [...document.querySelectorAll('.settings-block .field')].map((f) => {
    const label = f.querySelector('label')?.textContent
    const input = f.querySelector('input, select')
    return {
      label,
      tag: input?.tagName,
      value: input?.value,
      placeholder: input?.getAttribute('placeholder')
    }
  })
  const chips = [...document.querySelectorAll('.preset-chips .chip')].map((c) => c.textContent)
  return { fields, chips, modelValue: document.querySelectorAll('.field input')[2]?.value }
})
console.log(JSON.stringify(panel, null, 1))

await win.screenshot({ path: 'scripts/shots/settings-openai.png', timeout: 8000 }).catch(() => {})

// 点 DeepSeek 预设
await win.evaluate(() => {
  const chip = [...document.querySelectorAll('.preset-chips .chip')].find(
    (c) => c.textContent === 'DeepSeek'
  )
  chip?.click()
})
await win.waitForTimeout(400)
const after = await win.evaluate(() => {
  const inputs = [...document.querySelectorAll('.settings-block .field input')]
  return inputs.map((i) => i.value)
})
console.log('after DeepSeek preset:', JSON.stringify(after))
await win.screenshot({ path: 'scripts/shots/settings-openai-deepseek.png', timeout: 8000 }).catch(() => {})

await app.close()
