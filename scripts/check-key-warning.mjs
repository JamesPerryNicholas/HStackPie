// 智能体面板的「未配置 Key」提示：按当前供应商判断，配置好后不再显示
// 测试会改设置，结束后把设置文件恢复原样（原来没有就删掉测试生成的）
import { _electron as electron } from 'playwright'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const storePath = join(process.env.APPDATA || '', 'HStackPie', 'hstackpie-store.json')
const original = existsSync(storePath) ? readFileSync(storePath) : null

const app = await electron.launch({ args: ['.'], cwd: process.cwd() })
const win = await app.firstWindow()
await win.waitForSelector('#root', { timeout: 30000 })
await win.waitForTimeout(1200)
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}

// 通过界面的 store 更新设置，面板会跟着刷新
const setSettings = (patch) =>
  win.evaluate(async (p) => {
    const s = await window.api.settings.update(p)
    return s.aiProvider
  }, patch)
const openPanel = async () => {
  if ((await win.locator('.ai-panel').count()) === 0) {
    await win.keyboard.press('Control+Shift+I')
    await win.waitForSelector('.ai-panel', { timeout: 5000 })
  }
}
const reload = async () => {
  await win.reload()
  await win.waitForSelector('#root')
  await win.waitForTimeout(1000)
  await openPanel()
  await win.waitForTimeout(300)
}

try {
  await setSettings({ aiProvider: 'anthropic', anthropicApiKey: undefined, openaiApiKey: undefined, openaiBaseUrl: undefined })
  await reload()
  check('未配置时显示提示', (await win.locator('.ai-warn').count()) === 1)

  await setSettings({ aiProvider: 'openai', openaiApiKey: 'sk-test', openaiBaseUrl: 'https://api.deepseek.com/v1' })
  await reload()
  check('OpenAI 兼容已配置时不显示', (await win.locator('.ai-warn').count()) === 0)

  await setSettings({ aiProvider: 'anthropic', anthropicApiKey: 'sk-ant-test' })
  await reload()
  check('Anthropic 已配置时不显示', (await win.locator('.ai-warn').count()) === 0)
} finally {
  await app.close()
  if (original) writeFileSync(storePath, original)
  else rmSync(storePath, { force: true })
}

const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
