// 逐档截取滑块卡片，检查褶皱递增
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

const levels = ['Low', 'Medium', 'High', 'Extra', 'Max', 'Galaxy']
for (let i = 0; i < 6; i += 1) {
  await win.evaluate((idx) => {
    const hit = document.querySelector('.ge-hit')
    if (!hit) return
    const target = idx
    // 用键盘一次走到位
    hit.focus()
    const now = Number(hit.getAttribute('aria-valuenow'))
    const dir = target > now ? 'ArrowRight' : 'ArrowLeft'
    for (let k = 0; k < Math.abs(target - now); k += 1) {
      hit.dispatchEvent(new KeyboardEvent('keydown', { key: dir, bubbles: true }))
    }
  }, i)
  await win.waitForTimeout(1100)
  const state = await win.evaluate(() => {
    const card = document.querySelector('.ge-card')
    const hit = document.querySelector('.ge-hit')
    const tiers = [...document.querySelectorAll('.ge-brain g[data-tier]')].map((g) =>
      Number(g.getAttribute('opacity')).toFixed(2)
    )
    const fill = document.querySelector('.ge-fill')
    const r = card?.getBoundingClientRect()
    return {
      now: hit?.getAttribute('aria-valuenow'),
      label: hit?.getAttribute('aria-valuetext'),
      tiers,
      fillW: fill ? Math.round(fill.getBoundingClientRect().width) : null,
      w: r ? Math.round(r.width) : null
    }
  })
  console.log(levels[i], JSON.stringify(state))
  const card = await win.$('.ge-card')
  if (card) {
    await card.screenshot({ path: `${OUT}/${i}-${levels[i]}.png`, timeout: 8000 }).catch(() => {})
  }
}

await app.close()
