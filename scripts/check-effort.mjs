// 验证 GalaxyEffortSlider：打开设置面板，操作滑块并截图
import { _electron as electron } from 'playwright'
import { mkdirSync } from 'node:fs'

const OUT = 'scripts/shots'
mkdirSync(OUT, { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: process.cwd(),
  env: { ...process.env }
})

const win = await app.firstWindow()
win.on('console', (m) => {
  if (m.type() === 'error') console.log('[console error]', m.text())
})
await win.waitForSelector('#root', { timeout: 30000 })
await win.waitForTimeout(1500)

// 打开设置：侧边栏底部或标题栏的齿轮
const opened = await win.evaluate(() => {
  const btns = [...document.querySelectorAll('button')]
  const gear = btns.find((b) => {
    const label = (b.getAttribute('title') || '') + (b.getAttribute('aria-label') || '')
    return label.includes('设置')
  })
  if (gear) {
    gear.click()
    return 'gear'
  }
  const byText = btns.find((b) => b.textContent?.trim() === '设置')
  if (byText) {
    byText.click()
    return 'text'
  }
  return null
})
console.log('opened:', opened)
await win.waitForTimeout(800)

const hasSlider = await win.evaluate(() => Boolean(document.querySelector('.ge-stage')))
console.log('slider present:', hasSlider)

await win.screenshot({ path: `${OUT}/effort-1-open.png`, timeout: 8000 }).catch(() => {})

if (hasSlider) {
  // 走到 Galaxy 档
  await win.evaluate(() => {
    const hit = document.querySelector('.ge-hit')
    if (!hit) return
    hit.focus()
  })
  for (let i = 0; i < 5; i += 1) {
    await win.keyboard.press('ArrowRight')
    await win.waitForTimeout(260)
  }
  await win.waitForTimeout(900)
  await win.screenshot({ path: `${OUT}/effort-2-galaxy.png`, timeout: 8000 }).catch(() => {})

  const state = await win.evaluate(() => {
    const hit = document.querySelector('.ge-hit')
    const px = document.querySelector('.ge-pixels')
    const ctx = px?.getContext('2d')
    let nonEmpty = 0
    if (ctx && px) {
      const data = ctx.getImageData(0, 0, px.width, px.height).data
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) nonEmpty += 1
    }
    const tiers = [...document.querySelectorAll('.ge-brain g[data-tier]')].map((g) => ({
      tier: g.getAttribute('data-tier'),
      op: Number(g.getAttribute('opacity'))
    }))
    return {
      now: hit?.getAttribute('aria-valuenow'),
      text: hit?.getAttribute('aria-valuetext'),
      pixelCells: nonEmpty,
      tiers
    }
  })
  console.log('galaxy state:', JSON.stringify(state))

  // 回到 Low
  await win.evaluate(() => document.querySelector('.ge-hit')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })))
  await win.waitForTimeout(1200)
  await win.screenshot({ path: `${OUT}/effort-3-low.png`, timeout: 8000 }).catch(() => {})
  const lowState = await win.evaluate(() => {
    const hit = document.querySelector('.ge-hit')
    const tiers = [...document.querySelectorAll('.ge-brain g[data-tier]')].map((g) =>
      Number(g.getAttribute('opacity'))
    )
    return { now: hit?.getAttribute('aria-valuenow'), tiers }
  })
  console.log('low state:', JSON.stringify(lowState))

  // 拖动到 High
  const box = await win.evaluate(() => {
    const t = document.querySelector('.ge-track')
    if (!t) return null
    const r = t.getBoundingClientRect()
    return { x: r.x, y: r.y, w: r.width, h: r.height }
  })
  if (box) {
    await win.mouse.move(box.x + box.w * 0.15, box.y + box.h / 2)
    await win.mouse.down()
    await win.mouse.move(box.x + box.w * 0.5, box.y + box.h / 2, { steps: 12 })
    await win.mouse.up()
    await win.waitForTimeout(900)
    const dragState = await win.evaluate(() => {
      const hit = document.querySelector('.ge-hit')
      return { now: hit?.getAttribute('aria-valuenow'), text: hit?.getAttribute('aria-valuetext') }
    })
    console.log('after drag:', JSON.stringify(dragState))
    await win.screenshot({ path: `${OUT}/effort-4-drag.png`, timeout: 8000 }).catch(() => {})
  }

  // 窄宽度
  await win.setViewportSize({ width: 760, height: 900 }).catch(() => {})
  await win.waitForTimeout(600)
  const overflow = await win.evaluate(() => ({
    bodyScroll: document.body.scrollWidth,
    client: document.documentElement.clientWidth,
    stageH: document.querySelector('.ge-stage')?.getBoundingClientRect().height,
    cardW: document.querySelector('.ge-card')?.getBoundingClientRect().width
  }))
  console.log('narrow:', JSON.stringify(overflow))
}

await app.close()
