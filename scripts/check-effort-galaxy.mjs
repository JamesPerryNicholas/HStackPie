// Galaxy 档持续动画，截图前切到 reducedMotion 以获得稳定帧
import { _electron as electron } from 'playwright'
import { mkdirSync } from 'node:fs'

const OUT = 'scripts/shots/effort'
mkdirSync(OUT, { recursive: true })

const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env: { ...process.env } })
const win = await app.firstWindow()
await win.waitForSelector('#root', { timeout: 30000 })
await win.waitForTimeout(1200)

await win.evaluate(() => {
  const gear = [...document.querySelectorAll('button')].find((b) =>
    ((b.getAttribute('title') || '') + (b.getAttribute('aria-label') || '')).includes('设置')
  )
  gear?.click()
})
await win.waitForTimeout(700)

await win.emulateMedia({ reducedMotion: 'reduce' })
await win.waitForTimeout(300)

await win.evaluate(() => document.querySelector('.ge-hit')?.focus())
for (let i = 0; i < 6; i += 1) {
  await win.keyboard.press('ArrowRight')
  await win.waitForTimeout(120)
}
await win.waitForTimeout(900)

const state = await win.evaluate(() => {
  const px = document.querySelector('.ge-pixels')
  const ctx = px.getContext('2d')
  const data = ctx.getImageData(0, 0, px.width, px.height).data
  let painted = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted += 1
  const brain = document.querySelector('.ge-brain')
  return {
    now: document.querySelector('.ge-hit')?.getAttribute('aria-valuenow'),
    painted,
    fillOpacity: document.querySelector('.ge-fill')?.style.opacity,
    brainTransform: brain?.style.transform,
    brainFilter: brain?.style.filter
  }
})
console.log('galaxy-reduced:', JSON.stringify(state))

const card = await win.$('.ge-card')
if (card) await card.screenshot({ path: `${OUT}/5-Galaxy.png`, timeout: 10000 }).catch((e) => console.log('shot fail', e.message))

await app.close()
