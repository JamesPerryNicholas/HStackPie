/**
 * GalaxyEffortSlider 的框架无关核心：自建 DOM、自绘 Canvas、自管 RAF。
 * 挂载后创建，卸载时 destroy()。
 */

export const EFFORT_LEVELS = ['Low', 'Medium', 'High', 'Extra', 'Max', 'Galaxy'] as const
export type EffortLevelName = (typeof EFFORT_LEVELS)[number]

export interface EffortChangeDetail {
  value: number
  level: EffortLevelName
}

export interface GalaxyEngineOptions {
  value?: number
  reducedMotion?: boolean
  height?: number
  /** 允许放大到的最大倍数，默认 1（不放大） */
  maxScale?: number
}

export interface GalaxyEngine {
  setValue(value: number): void
  getValue(): number
  setReducedMotion(value: boolean | undefined): void
  destroy(): void
}

/* 设计稿几何（卡片坐标） */
const CARD_W = 440
const CARD_H = 184
const TRACK_W = 392
const TRACK_X = 16
const TRACK_SPAN = 358
const TRACK_TOP = 15 /* 轨道相对命中区顶部 */
const HIT_TOP = 88
const HIT_LEFT = 22
/* 舞台：卡片 + 粒子溢出的余量 */
const REF_W = 520
const REF_H = 188

const PALETTES: Array<Array<[number, number, number]>> = [
  [[49, 42, 45], [86, 57, 76], [125, 73, 112], [161, 89, 146], [175, 94, 157]],
  [[49, 42, 45], [81, 55, 76], [112, 69, 107], [143, 83, 139], [153, 87, 150]],
  [[49, 42, 45], [78, 56, 74], [108, 69, 110], [129, 84, 149], [136, 90, 163]],
  [[49, 42, 45], [77, 56, 74], [102, 67, 111], [118, 84, 153], [124, 90, 167]]
]
const STOP_POS = [0, 30, 60, 90, 100]

const TIERS: Array<{ level: number; width: number; paths: string[] }> = [
  { level: 1, width: 2.8, paths: ['M29 25Q28 21 24 21C20 21 18 17 21 14'] },
  { level: 2, width: 2.6, paths: ['M28 42C23 39 19 41 20 45Q21 48 25 47'] },
  { level: 3, width: 2.5, paths: ['M12 28C15 25 19 26 20 29Q21 33 17 34'] },
  { level: 4, width: 2.2, paths: ['M21 21Q18 19 15 22', 'M20 53Q24 55 27 51'] },
  { level: 5, width: 1.9, paths: ['M10 36Q13 34 16 37', 'M24 35Q27 37 25 40'] }
]

const LEFT_OUTLINE =
  'M30 14C30 5 20 4 16 12C9 11 5 20 9 26C2 30 3 39 10 43C6 50 11 59 19 57C24 63 30 58 30 52Z'
const BASE_FOLDS = 'M30 27Q28 35 22 35M10 43Q15 44 17 48M16 12Q13 17 16 20'

const PIXEL_COLORS = ['#80d5d8', '#dc8cd5', '#b3a3e8', '#7061b5', '#f4c1eb', '#6656a0']

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v)
const fract = (v: number): number => v - Math.floor(v)
const hash = (n: number): number => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453)
const smooth = (u: number): number => u * u * (3 - 2 * u)
const rgb = (c: [number, number, number]): string => `rgb(${c[0]}, ${c[1]}, ${c[2]})`

const REDUCED_MQL =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null

let instanceSeq = 0

export function createGalaxyEngine(
  host: HTMLElement,
  options: GalaxyEngineOptions = {}
): GalaxyEngine {
  const uid = `ge-${(instanceSeq += 1).toString(36)}`

  /* ---------- 状态 ---------- */
  let position = clamp(Math.round(options.value ?? 0), 0, 5)
  let velocity = 0
  let target = position
  let galaxy = target >= 5 ? 1 : 0
  let galaxyTarget = galaxy
  let galaxyVelocity = 0
  let entered = galaxy > 0 ? 0 : -1e9
  let clock = 0
  let dragging = false
  let dragStart = target
  let pointerId: number | null = null
  let scale = 1
  let destroyed = false
  let helpOpen = false
  let reducedOverride = options.reducedMotion
  let titleTimer = 0

  /* ---------- DOM ---------- */
  const stage = document.createElement('div')
  stage.className = 'ge-stage'

  const scaler = document.createElement('div')
  scaler.className = 'ge-scaler'

  const card = document.createElement('div')
  card.className = 'ge-card'
  scaler.appendChild(card)
  stage.appendChild(scaler)

  const title = document.createElement('div')
  title.className = 'ge-title'
  const word = document.createElement('span')
  word.className = 'ge-title-word'
  title.append('Effort', word)
  card.appendChild(title)

  const help = document.createElement('button')
  help.className = 'ge-help'
  help.type = 'button'
  help.setAttribute('aria-label', '关于思考强度')
  help.setAttribute('aria-expanded', 'false')
  help.innerHTML =
    '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/>' +
    '<path d="M9.5 8.2a2.6 2.6 0 0 1 5 .8c0 2-2.5 2.2-2.5 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
    '<path d="M12 16.5h.01" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>' +
    '</svg>'
  card.appendChild(help)

  const tip = document.createElement('div')
  tip.className = 'ge-tip'
  tip.id = `${uid}-tip`
  tip.setAttribute('role', 'tooltip')
  tip.textContent =
    '拖动脑形或用方向键选择 Low / Medium / High / Extra / Max / Galaxy。' +
    '档位越高脑褶越多，Galaxy 档会向外放出粒子。此设置只保存在本机。'
  help.setAttribute('aria-controls', tip.id)
  card.appendChild(tip)

  const hintRow = document.createElement('div')
  hintRow.className = 'ge-hint'
  hintRow.innerHTML = '<span>Faster</span><span>Smarter</span>'
  card.appendChild(hintRow)

  const recommended = document.createElement('div')
  recommended.className = 'ge-recommended'
  recommended.textContent = 'Recommended'
  card.appendChild(recommended)

  /* 粒子画布先加入，位于卡片内容下层 */
  const rays = document.createElement('canvas')
  rays.className = 'ge-rays'
  rays.width = 640
  rays.height = 390
  rays.style.left = '-100px'
  rays.style.top = '-60px'
  card.appendChild(rays)

  const hit = document.createElement('div')
  hit.className = 'ge-hit'
  hit.setAttribute('role', 'slider')
  hit.setAttribute('tabindex', '0')
  hit.setAttribute('aria-label', '思考强度')
  hit.setAttribute('aria-valuemin', '0')
  hit.setAttribute('aria-valuemax', '5')
  hit.setAttribute('aria-orientation', 'horizontal')
  card.appendChild(hit)

  const track = document.createElement('div')
  track.className = 'ge-track'
  hit.appendChild(track)

  const pixels = document.createElement('canvas')
  pixels.className = 'ge-pixels'
  pixels.width = TRACK_W
  pixels.height = 40
  track.appendChild(pixels)

  const fill = document.createElement('div')
  fill.className = 'ge-fill'
  track.appendChild(fill)

  const ticks = document.createElement('div')
  ticks.className = 'ge-ticks'
  for (let i = 0; i < 6; i += 1) {
    const dot = document.createElement('span')
    dot.className = i === 1 ? 'ge-tick tall' : 'ge-tick'
    dot.style.left = `${(i * TRACK_SPAN) / 5}px`
    ticks.appendChild(dot)
  }
  track.appendChild(ticks)

  const brain = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  brain.setAttribute('class', 'ge-brain')
  brain.setAttribute('width', '48')
  brain.setAttribute('height', '48')
  brain.setAttribute('viewBox', '0 0 64 64')
  brain.setAttribute('aria-hidden', 'true')
  hit.appendChild(brain)

  const brainG = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  brain.appendChild(brainG)

  function mkPath(
    d: string,
    o: { width?: number; filled?: boolean; mirror?: boolean; reveal?: boolean }
  ): SVGPathElement {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    p.setAttribute('d', d)
    if (o.mirror) p.setAttribute('transform', 'translate(64 0) scale(-1 1)')
    p.setAttribute('fill', o.filled ? 'var(--ge-fill)' : 'none')
    p.setAttribute('stroke', 'var(--ge-stroke)')
    p.setAttribute('stroke-width', String(o.width ?? 5))
    p.setAttribute('stroke-linecap', 'round')
    p.setAttribute('stroke-linejoin', 'round')
    if (o.reveal) {
      p.setAttribute('pathLength', '1')
      p.setAttribute('stroke-dasharray', '1')
      p.style.strokeDashoffset = 'var(--ge-fold-hidden, 1)'
    }
    return p
  }

  brainG.appendChild(mkPath(LEFT_OUTLINE, { filled: true, width: 5 }))
  brainG.appendChild(mkPath(LEFT_OUTLINE, { filled: true, width: 5, mirror: true }))
  brainG.appendChild(mkPath(BASE_FOLDS, { width: 4.2 }))
  brainG.appendChild(mkPath(BASE_FOLDS, { width: 4.2, mirror: true }))

  const tierGroups: Array<{ level: number; el: SVGGElement }> = []
  for (const tier of TIERS) {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    g.setAttribute('data-tier', String(tier.level))
    g.setAttribute('opacity', '0')
    g.style.setProperty('--ge-fold-hidden', '1')
    for (const d of tier.paths) {
      g.appendChild(mkPath(d, { width: tier.width, reveal: true }))
      g.appendChild(mkPath(d, { width: tier.width, reveal: true, mirror: true }))
    }
    brainG.appendChild(g)
    tierGroups.push({ level: tier.level, el: g })
  }

  host.appendChild(stage)

  const px = pixels.getContext('2d')
  const rx = rays.getContext('2d')

  /* ---------- 几何 ---------- */
  /* 轨道在命中区内居中：left 2px，宽 392；轨道内 x=16…374 为有效区间（358） */
  const TRACK_INSET = 16
  const TRACK_OFFSET = 2
  const brainYInHit = TRACK_TOP + 20 /* 36 */
  const brainXInHit = (): number =>
    TRACK_OFFSET + TRACK_INSET + (clamp(position, 0, 5) / 5) * TRACK_SPAN

  /* ---------- 状态到视觉 ---------- */
  function updateLabel(instant = false): void {
    const idx = Math.round(clamp(target, 0, 5))
    const name = EFFORT_LEVELS[idx]
    word.classList.toggle('galaxy', name === 'Galaxy')
    hit.setAttribute('aria-valuenow', String(idx))
    hit.setAttribute('aria-valuetext', name)
    window.clearTimeout(titleTimer)
    if (instant) {
      word.textContent = name
      return
    }
    word.textContent = ''
    ;[...name].forEach((ch, i) => {
      const span = document.createElement('span')
      span.textContent = ch
      span.style.animationDelay = `${i * 15}ms`
      word.appendChild(span)
    })
  }

  function pushFill(): void {
    const p = clamp(position, 0, 5)
    const g = clamp(galaxy, 0, 1)
    const t = clamp(p - 1, 0, 3)
    const index = Math.min(2, Math.floor(t))
    const blend = t - index
    const a = PALETTES[index]
    const b = PALETTES[index + 1]
    const stops: string[] = []
    for (let i = 0; i < 5; i += 1) {
      const c = [0, 1, 2].map((k) =>
        Math.round(a[i][k] + (b[i][k] - a[i][k]) * blend)
      ) as [number, number, number]
      stops.push(`${rgb(c)} ${STOP_POS[i]}%`)
    }
    fill.style.backgroundImage = `linear-gradient(90deg, ${stops.join(', ')})`
    fill.style.opacity = String(1 - g)
    /* 填充止于脑形中心，两侧各留 16px */
    fill.style.left = `${TRACK_INSET}px`
    fill.style.width = `${(p / 5) * TRACK_SPAN}px`
  }

  function pushFolds(): void {
    const p = clamp(position, 0, 5)
    for (const tier of tierGroups) {
      const u = clamp((p - tier.level + 0.85) / 0.7, 0, 1)
      const reveal = smooth(u)
      tier.el.setAttribute('opacity', String(reveal))
      tier.el.style.setProperty('--ge-fold-hidden', String(1 - reveal))
    }
  }

  function pushBrain(): void {
    const g = clamp(galaxy, 0, 1)
    const age = Math.max(0, clock - entered)
    const burst = Math.exp(-age * 6) * g
    brain.style.left = `${brainXInHit()}px`
    brain.style.top = `${brainYInHit}px`
    brain.style.transform = `translate(-50%, -50%) scale(${(1 + 0.25 * g + 0.2 * burst).toFixed(3)})`
    brain.style.setProperty(
      '--ge-fill',
      `rgb(${Math.round(255 - 85 * g)}, ${Math.round(146 + 4 * g)}, ${Math.round(206 + 39 * g)})`
    )
    brain.style.setProperty(
      '--ge-stroke',
      `rgb(${Math.round(101 - 45 * g)}, ${Math.round(14 + 2 * g)}, ${Math.round(60 + 77 * g)})`
    )
    brain.style.filter =
      g > 0.01
        ? `drop-shadow(0 0 ${(4 + 10 * burst).toFixed(1)}px #8351ff) drop-shadow(0 0 ${(9 + 15 * burst).toFixed(1)}px #7543fc70)`
        : 'none'
  }

  function pushShake(): void {
    const g = clamp(galaxy, 0, 1)
    const age = Math.max(0, clock - entered)
    const amp = g * (0.28 + Math.exp(-age * 7) * 2.1)
    card.style.transform = `translate(${(Math.sin(clock * 93) * amp).toFixed(2)}px, ${(Math.cos(clock * 117) * amp * 0.65).toFixed(2)}px)`
  }

  function drawPixels(): void {
    if (!px) return
    const g = clamp(galaxy, 0, 1)
    px.clearRect(0, 0, TRACK_W, 40)
    if (g <= 0.002) return
    const cols = 49
    const rows = 5
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const n = row * cols + col
        const seed = hash(n + 7)
        const wave = 0.5 + 0.5 * Math.sin(clock * (2 + 3 * seed) + n * 1.618)
        const density = 0.14 + 0.78 * Math.pow(col / 48, 1.6)
        if (seed > density + 0.16 * Math.sin(clock * 1.8 + col * 0.2)) continue
        px.globalAlpha = clamp(g * (0.18 + 0.72 * wave) * (0.22 + 0.78 * (col / 48)), 0, 1)
        px.fillStyle = PIXEL_COLORS[Math.floor(hash(n + 211) * 6) % 6]
        const size = seed > 0.74 ? 5.7 : 5.1
        px.beginPath()
        px.roundRect(col * 8 + 1, row * 8 + 0.5, size, size, 1.3)
        px.fill()
      }
    }
    px.globalAlpha = 1
  }

  function drawRays(): void {
    if (!rx) return
    const g = clamp(galaxy, 0, 1)
    rx.clearRect(0, 0, 640, 390)
    if (g <= 0.002) return
    const age = Math.max(0, clock - entered)
    /* 卡片坐标 → 画布坐标（画布在卡片内 left:-100 top:-60，轨道 left:2、padding 16） */
    const cx =
      100 + HIT_LEFT + TRACK_OFFSET + TRACK_INSET + (clamp(position, 0, 5) / 5) * TRACK_SPAN
    const cy = 60 + HIT_TOP + brainYInHit
    for (let ray = 0; ray < 26; ray += 1) {
      const angle = ray * 2.399963
      const seed = hash(ray + 94)
      const speed = 15 + 24 * seed
      for (let dot = 0; dot < 7; dot += 1) {
        const radius =
          24 + ((dot * 11 + clock * speed + seed * 30) % 48) + Math.exp(-age * 5) * dot * 3
        const fade = Math.pow(1 - clamp((radius - 24) / 62, 0, 1), 1.6)
        const pulse = Math.pow(0.45 + 0.55 * Math.sin(clock * 4 + ray + dot), 2)
        const alpha = g * fade * pulse * (0.4 + 0.35 * Math.exp(-age * 5))
        if (alpha <= 0.004) continue
        rx.globalAlpha = clamp(alpha, 0, 1)
        rx.fillStyle = PIXEL_COLORS[(ray + dot) % 6]
        const size = seed > 0.65 ? 3 : 2
        rx.fillRect(
          cx + Math.cos(angle) * radius - size / 2,
          cy + Math.sin(angle) * radius - size / 2,
          size,
          size
        )
      }
    }
    rx.globalAlpha = 1
  }

  function paintAll(): void {
    pushFill()
    pushFolds()
    pushBrain()
    pushShake()
    drawPixels()
    drawRays()
  }

  /* ---------- 动效循环 ---------- */
  const reduced = (): boolean => reducedOverride ?? Boolean(REDUCED_MQL?.matches)

  function isActive(): boolean {
    const wantGalaxy = Math.round(target) >= 5 ? 1 : 0
    return (
      Math.abs(position - target) > 0.0002 ||
      Math.abs(velocity) > 0.002 ||
      Math.abs(galaxy - wantGalaxy) > 0.002 ||
      Math.abs(galaxyVelocity) > 0.002 ||
      galaxy > 0.002
    )
  }

  function snap(): void {
    position = target
    velocity = 0
    galaxy = Math.round(target) >= 5 ? 1 : 0
    galaxyVelocity = 0
    if (galaxy > 0 && entered < -1e8) entered = clock
    paintAll()
  }

  let raf = 0
  let last = 0
  let onScreen = true

  const visible = (): boolean => !destroyed && onScreen && !document.hidden

  function tick(now: number): void {
    raf = 0
    if (!visible() || reduced()) return
    const dt = last ? Math.min(0.032, (now - last) / 1000) : 0
    last = now
    clock += dt

    const wantGalaxy = Math.round(target) >= 5 ? 1 : 0
    if (wantGalaxy === 1 && galaxyTarget === 0) entered = clock
    galaxyTarget = wantGalaxy

    const sub = dt / 3
    for (let i = 0; i < 3; i += 1) {
      velocity += ((target - position) * 420 - velocity * 32) * sub
      position += velocity * sub
    }
    if (Math.abs(target - position) < 0.0002 && Math.abs(velocity) < 0.002) {
      position = target
      velocity = 0
    }
    for (let i = 0; i < 3; i += 1) {
      galaxyVelocity += ((galaxyTarget - galaxy) * 190 - galaxyVelocity * 25) * sub
      galaxy += galaxyVelocity * sub
    }
    if (Math.abs(galaxyTarget - galaxy) < 0.001 && Math.abs(galaxyVelocity) < 0.002) {
      galaxy = galaxyTarget
      galaxyVelocity = 0
    }
    galaxy = clamp(galaxy, 0, 1)

    paintAll()
    if (isActive()) raf = requestAnimationFrame(tick)
  }

  function kick(): void {
    if (!visible() || raf || reduced()) return
    last = performance.now()
    raf = requestAnimationFrame(tick)
  }

  function halt(): void {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    last = 0
  }

  function refreshMotion(): void {
    if (reduced()) {
      halt()
      snap()
    } else {
      kick()
    }
  }

  /* ---------- 交互 ---------- */
  function commit(value: number): void {
    const next = clamp(Math.round(value), 0, 5)
    target = next
    updateLabel()
    if (reduced()) snap()
    else kick()
    host.dispatchEvent(
      new CustomEvent<EffortChangeDetail>('effort-change', {
        detail: { value: next, level: EFFORT_LEVELS[next] },
        bubbles: true,
        composed: true
      })
    )
  }

  function valueFromClientX(clientX: number): number {
    const rect = track.getBoundingClientRect()
    if (!rect.width) return target
    const local = (clientX - rect.left) / scale
    return clamp((local / TRACK_SPAN) * 5, 0, 5)
  }

  function preview(value: number): void {
    target = clamp(value, 0, 5)
    updateLabel()
    if (reduced()) snap()
    else kick()
  }

  function onPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (pointerId !== null) return
    pointerId = e.pointerId
    dragging = true
    dragStart = Math.round(clamp(target, 0, 5))
    hit.focus({ preventScroll: true })
    try {
      hit.setPointerCapture(e.pointerId)
    } catch {
      /* 忽略 */
    }
    preview(valueFromClientX(e.clientX))
    e.preventDefault()
  }

  function onPointerMove(e: PointerEvent): void {
    if (!dragging || e.pointerId !== pointerId) return
    preview(valueFromClientX(e.clientX))
    e.preventDefault()
  }

  function endPointer(e: PointerEvent, cancel: boolean): void {
    if (e.pointerId !== pointerId) return
    dragging = false
    try {
      hit.releasePointerCapture(e.pointerId)
    } catch {
      /* 忽略 */
    }
    pointerId = null
    if (cancel) preview(dragStart)
    else commit(target)
  }

  const onPointerUp = (e: PointerEvent): void => endPointer(e, false)
  const onPointerCancel = (e: PointerEvent): void => endPointer(e, true)

  function onKeyDown(e: KeyboardEvent): void {
    const idx = Math.round(clamp(target, 0, 5))
    let next: number
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = idx - 1
        break
      case 'ArrowRight':
      case 'ArrowUp':
        next = idx + 1
        break
      case 'Home':
      case 'Escape':
        next = 0
        break
      case 'End':
        next = 5
        break
      case 'PageUp':
        next = idx + 2
        break
      case 'PageDown':
        next = idx - 2
        break
      default:
        return
    }
    e.preventDefault()
    if (dragging && pointerId !== null) {
      try {
        hit.releasePointerCapture(pointerId)
      } catch {
        /* 忽略 */
      }
      dragging = false
      pointerId = null
    }
    commit(clamp(next, 0, 5))
  }

  /* 悬停/聚焦临时显示，点击锁定；锁定后鼠标移开不收起 */
  let helpPinned = false

  function showTip(on: boolean): void {
    helpOpen = on
    tip.classList.toggle('show', on)
    help.setAttribute('aria-expanded', on ? 'true' : 'false')
  }

  const onHelpClick = (): void => {
    if (helpPinned) {
      helpPinned = false
      showTip(false)
      return
    }
    helpPinned = true
    showTip(true)
  }
  const onHelpEnter = (): void => {
    if (!helpPinned) showTip(true)
  }
  const onHelpLeave = (): void => {
    if (!helpPinned) showTip(false)
  }
  const onHelpFocus = (): void => showTip(true)
  const onHelpBlur = (): void => {
    helpPinned = false
    showTip(false)
  }

  function onDocKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' && helpOpen) {
      helpPinned = false
      showTip(false)
    }
  }

  function onDocDown(e: PointerEvent): void {
    if (!helpOpen) return
    if (e.target instanceof Node && help.contains(e.target)) return
    helpPinned = false
    showTip(false)
  }

  hit.addEventListener('pointerdown', onPointerDown)
  hit.addEventListener('pointermove', onPointerMove)
  hit.addEventListener('pointerup', onPointerUp)
  hit.addEventListener('pointercancel', onPointerCancel)
  hit.addEventListener('keydown', onKeyDown)
  help.addEventListener('click', onHelpClick)
  help.addEventListener('mouseenter', onHelpEnter)
  help.addEventListener('mouseleave', onHelpLeave)
  help.addEventListener('focus', onHelpFocus)
  help.addEventListener('blur', onHelpBlur)
  document.addEventListener('keydown', onDocKey)
  document.addEventListener('pointerdown', onDocDown)

  /* ---------- 缩放 ---------- */
  function applyScale(): void {
    const w = stage.clientWidth || host.clientWidth || REF_W
    /* 卡片内容 258 + 上下各 2px，画布只多留一点给光晕 */
    const hWanted = options.height ?? CARD_H + 4
    const maxScale = Math.min(w / REF_W, hWanted / REF_H)
    const cap = options.maxScale ?? 1
    scale = clamp(Math.min(cap, maxScale), 0.2, cap)
    scaler.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(4)})`
    stage.style.height = `${Math.round(REF_H * scale)}px`
  }

  const ro =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => applyScale()) : null
  ro?.observe(stage)

  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            const next = entries.some((e) => e.isIntersecting)
            if (next === onScreen) return
            onScreen = next
            if (onScreen) kick()
            else halt()
          },
          { threshold: 0 }
        )
      : null
  io?.observe(stage)

  function onVisibility(): void {
    if (document.hidden) halt()
    else kick()
  }
  document.addEventListener('visibilitychange', onVisibility)

  function onReducedChange(): void {
    refreshMotion()
  }
  REDUCED_MQL?.addEventListener('change', onReducedChange)

  /* ---------- 初始化 ---------- */
  applyScale()
  updateLabel(true)
  if (reduced()) {
    position = target
    galaxy = Math.round(target) >= 5 ? 1 : 0
    if (galaxy > 0) entered = clock
    paintAll()
  } else {
    kick()
  }

  return {
    setValue(value: number) {
      const next = clamp(Math.round(value), 0, 5)
      if (next === Math.round(target)) return
      target = next
      updateLabel()
      if (reduced()) snap()
      else kick()
    },
    getValue: () => Math.round(clamp(target, 0, 5)),
    setReducedMotion(value: boolean | undefined) {
      reducedOverride = value
      refreshMotion()
    },
    destroy() {
      destroyed = true
      halt()
      window.clearTimeout(titleTimer)
      ro?.disconnect()
      io?.disconnect()
      REDUCED_MQL?.removeEventListener('change', onReducedChange)
      document.removeEventListener('keydown', onDocKey)
      document.removeEventListener('visibilitychange', onVisibility)
      hit.removeEventListener('pointerdown', onPointerDown)
      hit.removeEventListener('pointermove', onPointerMove)
      hit.removeEventListener('pointerup', onPointerUp)
      hit.removeEventListener('pointercancel', onPointerCancel)
      hit.removeEventListener('keydown', onKeyDown)
      help.removeEventListener('click', onHelpClick)
      help.removeEventListener('mouseenter', onHelpEnter)
      help.removeEventListener('mouseleave', onHelpLeave)
      help.removeEventListener('focus', onHelpFocus)
      help.removeEventListener('blur', onHelpBlur)
      document.removeEventListener('pointerdown', onDocDown)
      stage.remove()
    }
  }
}
