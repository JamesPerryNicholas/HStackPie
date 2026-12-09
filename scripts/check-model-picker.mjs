// 模型选择器：在线列表能拉到、能选中，且不保存设置（不改动本机配置）
import { _electron as electron } from 'playwright'
import http from 'node:http'

// 本地模拟一个 OpenAI 兼容的 /models 接口
const MODELS = ['deepseek-chat', 'deepseek-reasoner', 'gpt-4o', 'gpt-4o-mini', 'qwen-plus']
const server = http.createServer((req, res) => {
  if (req.url === '/v1/models') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ data: MODELS.map((id) => ({ id })) }))
  } else {
    res.writeHead(404)
    res.end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/v1`

const app = await electron.launch({ args: ['.'], cwd: process.cwd() })
const win = await app.firstWindow()
await win.waitForSelector('#root', { timeout: 30000 })
await win.waitForTimeout(1200)
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}

try {
  await win.evaluate(() => {
    ;[...document.querySelectorAll('button')]
      .find((b) => ((b.getAttribute('title') || '') + (b.getAttribute('aria-label') || '')).includes('设置'))
      ?.click()
  })
  await win.waitForSelector('.model-trigger', { timeout: 5000 })

  // 1. Anthropic：内置列表里换一个模型（先切到 Anthropic，不管本机当前用哪家）
  await win.locator('.seg-btn', { hasText: 'Anthropic' }).click()
  await win.waitForTimeout(300)
  await win.click('.model-trigger')
  await win.waitForSelector('.model-menu')
  await win.locator('.model-opt', { hasText: 'Sonnet' }).first().click()
  const t1 = await win.locator('.model-trigger').innerText()
  check('Anthropic 选中 Sonnet', t1.includes('Sonnet'), JSON.stringify(t1))
  check('选完后菜单关闭', (await win.locator('.model-menu').count()) === 0)

  // 2. OpenAI 兼容：填地址 → 失焦拉列表
  await win.locator('.seg-btn', { hasText: 'OpenAI' }).click()
  const url = win.locator('input[placeholder="https://api.openai.com/v1"]')
  await url.fill(base)
  await url.blur()
  await win.waitForSelector('.model-status >> text=已在线获取', { timeout: 8000 })
  const status = await win.locator('.model-status').innerText()
  check('在线拉取到模型', status.includes(`${MODELS.length}`), JSON.stringify(status))

  // 当前填的是 gpt-4o，菜单仍应列出全部模型（旧 datalist 只显示匹配项）
  await win.click('.model-trigger')
  const count = await win.locator('.model-opt').count()
  check('菜单列出全部模型', count === MODELS.length, `count=${count}`)
  await win.locator('.model-opt', { hasText: 'deepseek-reasoner' }).click()
  const t2 = await win.locator('.model-trigger').innerText()
  check('选中 deepseek-reasoner', t2.includes('deepseek-reasoner'), JSON.stringify(t2))

  // 搜索 + 回车
  await win.click('.model-trigger')
  await win.fill('.model-search', 'qwen')
  await win.keyboard.press('Enter')
  const t3 = await win.locator('.model-trigger').innerText()
  check('搜索后回车选中 qwen-plus', t3.includes('qwen-plus'), JSON.stringify(t3))

  // 手动输入不在列表里的模型
  await win.click('.model-trigger')
  await win.fill('.model-search', 'my-custom-model')
  await win.locator('.model-opt', { hasText: '使用「my-custom-model」' }).click()
  const t4 = await win.locator('.model-trigger').innerText()
  check('手动输入自定义模型', t4.includes('my-custom-model'), JSON.stringify(t4))

  // Esc 只关菜单，不关设置弹窗
  await win.click('.model-trigger')
  await win.keyboard.press('Escape')
  check('Esc 关闭菜单', (await win.locator('.model-menu').count()) === 0)
  check('设置弹窗仍在', (await win.locator('.model-trigger').count()) === 1)
} finally {
  // 不点保存，直接关掉，避免改动本机设置
  await app.close()
  server.close()
}

const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
