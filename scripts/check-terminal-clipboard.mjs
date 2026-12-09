// 交互终端的右键菜单：选中文字右键复制，右键粘贴
// 只跑 echo；结束后恢复设置文件和剪贴板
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
const clip = {
  read: () => app.evaluate(({ clipboard }) => clipboard.readText()),
  write: (t) => app.evaluate(({ clipboard }, text) => clipboard.writeText(text), t)
}
const savedClip = await clip.read().catch(() => '')
const screen = () => win.locator('.sc-xterm .xterm-rows').innerText()
const waitScreen = async (re, ms = 8000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const t = await screen().catch(() => '')
    if (re.test(t)) return t
    await win.waitForTimeout(150)
  }
  return screen().catch(() => '')
}
const menuItem = (name) => win.locator('.menu .menu-item', { hasText: name })

try {
  await win.waitForSelector('#root', { timeout: 30000 })
  await win.evaluate(() => window.api.settings.update({ allowWriteCommands: true }))
  await win.reload()
  await win.waitForSelector('#root', { timeout: 30000 })
  await win.waitForTimeout(1000)
  await win.locator('.sidebar .seg-nav button').nth(1).click()
  await win.locator('.server-card').first().click()
  await win.locator('.sc-mode button', { hasText: '终端' }).click()
  await win.waitForSelector('.sc-xterm .xterm-rows', { timeout: 20000 })
  await waitScreen(/[$#]\s*$/m, 15000)
  await win.locator('.sc-xterm').click()
  await win.keyboard.type('echo copyme-4242')
  await win.keyboard.press('Enter')
  await waitScreen(/^copyme-4242\s*$/m)

  // 没选中时右键：复制是灰的
  const box = await win.locator('.sc-xterm').boundingBox()
  await win.mouse.click(box.x + box.width - 60, box.y + box.height - 40, { button: 'right' })
  await win.waitForSelector('.menu')
  check('没选中时“复制”不可点', await menuItem('复制').isDisabled())
  await win.keyboard.press('Escape')

  // 双击选中输出的那一行文字，右键 → 复制
  const row = win.locator('.sc-xterm .xterm-rows > div', { hasText: /^copyme-4242\s*$/ }).first()
  const rb = await row.boundingBox()
  await win.mouse.dblclick(rb.x + 30, rb.y + rb.height / 2)
  await win.mouse.click(rb.x + 30, rb.y + rb.height / 2, { button: 'right' })
  await win.waitForSelector('.menu')
  await win.screenshot({ path: 'release/terminal-menu.png', clip: { x: box.x, y: box.y, width: Math.min(700, box.width), height: 300 } })
  check('选中后“复制”可点', !(await menuItem('复制').isDisabled()))
  await menuItem('复制').click()
  await win.waitForTimeout(300)
  const copied = await clip.read()
  check('右键复制到系统剪贴板', copied.trim() === 'copyme-4242', JSON.stringify(copied))

  // 剪贴板放一条命令，右键 → 粘贴
  await clip.write('echo pasted-$((6*7))')
  await win.mouse.click(box.x + box.width - 60, box.y + box.height - 40, { button: 'right' })
  await win.waitForSelector('.menu')
  await menuItem('粘贴').click()
  await win.waitForTimeout(200)
  await win.keyboard.press('Enter')
  const after = await waitScreen(/^pasted-42\s*$/m)
  check('右键粘贴到终端', /^pasted-42\s*$/m.test(after), JSON.stringify(after.trim().split('\n').slice(-12)))
  check('粘贴不带控制码 [200~', !/\[20[01]~/.test(after))

  // Ctrl+V 也能粘贴，同样不带控制码
  await clip.write('echo ctrlv-$((5*5))')
  await win.locator('.sc-xterm').click()
  await win.keyboard.press('Control+v')
  await win.waitForTimeout(200)
  await win.keyboard.press('Enter')
  const after2 = await waitScreen(/^ctrlv-25\s*$/m)
  check('Ctrl+V 粘贴', /^ctrlv-25\s*$/m.test(after2) && !/\[20[01]~/.test(after2), JSON.stringify(after2.trim().split('\n').slice(-3)))
  check('Ctrl+V 只贴一次', !/ctrlv-\$\(\(5\*5\)\)echo/.test(after2))
} finally {
  await clip.write(savedClip).catch(() => undefined)
  await app.close()
  if (original) writeFileSync(storePath, original)
  else rmSync(storePath, { force: true })
}
const failed = results.filter((r) => !r).length
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
