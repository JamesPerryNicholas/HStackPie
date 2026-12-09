// 自动更新界面：设置 → 关于 显示版本与「检查更新」，新版本下载好后右下角出现提示
// 用打包好的免安装版启动（应提示安装后才能自动更新）；不保存任何设置，结束后恢复设置文件
import { _electron as electron } from 'playwright'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const storePath = join(process.env.APPDATA || '', 'HStackPie', 'hstackpie-store.json')
const original = existsSync(storePath) ? readFileSync(storePath) : null
const exe = join(process.cwd(), 'release', 'win-unpacked', 'HStackPie.exe')
const version = JSON.parse(readFileSync('package.json', 'utf8')).version

const app = await electron.launch({ executablePath: exe, args: [] })
const win = await app.firstWindow()
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}

try {
  await win.waitForSelector('#root', { timeout: 30000 })
  await win.waitForTimeout(1500)

  const st = await win.evaluate(() => window.api.update.status())
  check('主进程能报告更新状态', st?.current === version && st.state === 'disabled', JSON.stringify(st))

  await win.click('.sidebar-foot button[title="设置"]')
  await win.waitForSelector('.settings-modal')
  await win.locator('.settings-nav-item', { hasText: '关于' }).click()
  await win.waitForTimeout(400)
  const row = await win.locator('.set-row', { hasText: '版本' }).innerText()
  check('关于页显示当前版本', row.includes(version), row.replace(/\n/g, ' | '))
  check('免安装版提示要先安装', row.includes('安装后才能自动更新'))
  const btn = win.locator('.upd-control button', { hasText: '检查更新' })
  check('有「检查更新」按钮（免安装版禁用）', (await btn.count()) === 1 && (await btn.isDisabled()))
  const box = await win.locator('.settings-modal').boundingBox()
  await win.screenshot({ path: 'release/update-about.png', clip: box })
  await win.locator('.modal-footer button', { hasText: '取消' }).click()

  // 模拟「新版本已下载」：主进程推送 ready 状态，右下角应出现提示
  await app.evaluate(({ BrowserWindow }, v) => {
    BrowserWindow.getAllWindows()[0].webContents.send('update:status', {
      state: 'ready',
      current: v,
      version: '9.9.9',
      percent: 100
    })
  }, version)
  await win.waitForSelector('.upd-banner', { timeout: 3000 })
  const banner = await win.locator('.upd-banner').innerText()
  check('右下角出现更新提示', banner.includes('9.9.9') && banner.includes('重启更新'), banner.replace(/\n/g, ' | '))
  const bb = await win.locator('.upd-banner').boundingBox()
  const vp = win.viewportSize() ?? (await win.evaluate(() => ({ width: innerWidth, height: innerHeight })))
  check('提示在右下角且完整可见', bb.x + bb.width <= vp.width && bb.y + bb.height <= vp.height && bb.x > vp.width / 2)
  await win.screenshot({ path: 'release/update-banner.png', clip: { x: bb.x - 20, y: bb.y - 20, width: bb.width + 40, height: bb.height + 40 } })
  await win.locator('.upd-banner-close').click()
  await win.waitForTimeout(200)
  check('点「稍后」可以关掉提示', (await win.locator('.upd-banner').count()) === 0)
} catch (err) {
  console.log('FAIL', 'exception', err.message)
  results.push(false)
} finally {
  await app.close()
  if (original) writeFileSync(storePath, original)
}
const passed = results.filter(Boolean).length
console.log(`${passed}/${results.length} passed`)
process.exit(passed === results.length ? 0 : 1)
