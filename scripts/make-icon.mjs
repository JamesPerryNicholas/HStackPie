import fs from 'node:fs'
import zlib from 'node:zlib'

const SIZE = 256
const px = new Uint8Array(SIZE * SIZE * 4)

const srgb = (v) => {
  const c = v / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function set(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return
  const i = (y * SIZE + x) * 4
  px[i] = r
  px[i + 1] = g
  px[i + 2] = b
  px[i + 3] = a
}

// 圆角矩形覆盖率（4x4 超采样抗锯齿）
function coverage(x, y, rect) {
  const { x0, y0, x1, y1, r } = rect
  let hit = 0
  for (let sy = 0; sy < 4; sy++) {
    for (let sx = 0; sx < 4; sx++) {
      const px_ = x + (sx + 0.5) / 4
      const py_ = y + (sy + 0.5) / 4
      if (px_ < x0 || px_ > x1 || py_ < y0 || py_ > y1) continue
      const dx = px_ < x0 + r ? x0 + r - px_ : px_ > x1 - r ? px_ - (x1 - r) : 0
      const dy = py_ < y0 + r ? y0 + r - py_ : py_ > y1 - r ? py_ - (y1 - r) : 0
      if (dx * dx + dy * dy <= r * r) hit++
    }
  }
  return hit / 16
}

const base = { x0: 12, y0: 12, x1: 244, y1: 244, r: 56 }

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const a = coverage(x, y, base)
    if (a <= 0) continue

    // 浅色渐变背景（左上偏白，右下偏灰蓝），叠加极淡纵向明暗
    const t = (x + y) / (2 * SIZE)
    let r = Math.round(250 - t * 12)
    let g = Math.round(252 - t * 12)
    let b = Math.round(255 - t * 8)

    // 顶部 1px 高光
    if (y < 16) {
      r = Math.min(255, r + 4)
      g = Math.min(255, g + 4)
      b = Math.min(255, b + 3)
    }

    set(x, y, r, g, b, Math.round(a * 255))
  }
}

// 数据库图形：叠放三层的圆柱侧壁 + 顶部椭圆
function ellipse(cx, cy, rx, ry, fill, alphaMul = 1) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue
      const nx = (x + 0.5 - cx) / rx
      const ny = (y + 0.5 - cy) / ry
      if (nx * nx + ny * ny > 1) continue
      const i = (y * SIZE + x) * 4
      const existA = px[i + 3] / 255
      if (existA <= 0) continue
      const srcA = alphaMul
      const outA = srcA + existA * (1 - srcA)
      px[i] = Math.round((fill[0] * srcA + px[i] * existA * (1 - srcA)) / outA)
      px[i + 1] = Math.round((fill[1] * srcA + px[i + 1] * existA * (1 - srcA)) / outA)
      px[i + 2] = Math.round((fill[2] * srcA + px[i + 2] * existA * (1 - srcA)) / outA)
      px[i + 3] = Math.round(outA * 255)
    }
  }
}

const BLUE = [79, 140, 255]
const BLUE_DEEP = [47, 108, 226]
const BLUE_SOFT = [120, 168, 255]

// 圆柱体：从 y=150 到 y=196 的主体
const bodyTop = 108
const cx = 128
const rx = 74
const ry = 21

for (let layer = 0; layer < 3; layer++) {
  const cy = bodyTop + layer * 27
  const shade = layer === 0 ? BLUE : layer === 1 ? BLUE_DEEP : BLUE
  // 侧壁
  for (let y = cy; y <= cy + 27; y++) {
    for (let x = cx - rx; x <= cx + rx; x++) {
      const nx = (x + 0.5 - cx) / rx
      if (nx * nx > 1) continue
      const edgeFade = Math.sqrt(1 - nx * nx)
      const i = (y * SIZE + x) * 4
      if (px[i + 3] === 0) continue
      const k = 0.55 + 0.45 * edgeFade
      set(x, y, Math.round(shade[0] * k), Math.round(shade[1] * k), Math.round(shade[2] * k), 255)
    }
  }
  // 顶面椭圆
  ellipse(cx, cy, rx, ry, layer === 0 ? BLUE_SOFT : BLUE, 1)
}

// 统一裁掉超出圆角卡片的部分
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const i = (y * SIZE + x) * 4
    if (px[i + 3] === 0) continue
    const a = coverage(x, y, base)
    if (a <= 0) {
      px[i + 3] = 0
    } else if (a < 1) {
      px[i + 3] = Math.min(px[i + 3], Math.round(a * 255))
    }
  }
}

// 编码 PNG
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

let crcTable = null
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c
    }
  }
  let c = -1
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return c ^ -1
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // RGBA

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0
  Buffer.from(px.buffer, y * SIZE * 4, SIZE * 4).copy(raw, y * (SIZE * 4 + 1) + 1)
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0))
])

fs.writeFileSync(process.argv[2] ?? 'stackpie.png', png)
console.log('written', png.length, 'bytes')
