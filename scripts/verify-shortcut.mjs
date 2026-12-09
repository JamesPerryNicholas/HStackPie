import { _electron as electron } from 'playwright'
import path from 'node:path'

const appDir = 'D:/HStackPieApp/app'
const app = await electron.launch({
  executablePath: path.join(appDir, 'electron.exe'),
  args: ['.'],
  cwd: appDir,
  timeout: 60000
})
const win = await app.firstWindow()
await win.waitForLoadState('domcontentloaded')
await win.waitForTimeout(1800)

const errors = []
win.on('pageerror', (e) => errors.push(e.message))

const info = await win.evaluate(() => ({
  title: document.title,
  hasSidebar: Boolean(document.querySelector('.sidebar')),
  brand: document.querySelector('.brand')?.textContent?.trim(),
  bodyLen: document.body.innerText.length
}))

console.log('TITLE:', info.title)
console.log('BRAND:', info.brand)
console.log('SIDEBAR:', info.hasSidebar, 'TEXT LEN:', info.bodyLen)
console.log('API BRIDGE:', await win.evaluate(() => typeof window.api?.db?.query))
console.log('PAGE ERRORS:', JSON.stringify(errors))

await win.screenshot({ path: 'D:/HStackPieApp/shortcut-check.png' })
await app.close()
