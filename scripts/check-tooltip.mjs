import { _electron as electron } from 'playwright'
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
await win.click('.ge-help')
await win.waitForTimeout(350)
const state = await win.evaluate(() => {
  const tip = document.querySelector('.ge-tip')
  const help = document.querySelector('.ge-help')
  return {
    visible: tip ? getComputedStyle(tip).visibility : null,
    opacity: tip ? getComputedStyle(tip).opacity : null,
    expanded: help?.getAttribute('aria-expanded'),
    text: tip?.textContent?.slice(0, 40)
  }
})
console.log(JSON.stringify(state))
const card = await win.$('.ge-card')
if (card) await card.screenshot({ path: 'scripts/shots/effort/tooltip.png', timeout: 8000 }).catch(() => {})
await win.keyboard.press('Escape')
await win.waitForTimeout(300)
console.log('after esc:', await win.evaluate(() => document.querySelector('.ge-help')?.getAttribute('aria-expanded')))
await app.close()
