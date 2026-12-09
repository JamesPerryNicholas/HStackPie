import fs from 'node:fs'
import zlib from 'node:zlib'

const src = fs.readFileSync(process.argv[2])

// 解析 PNG，取出 RGBA 像素
function readPng(buf) {
  let off = 8
  let width = 0
  let height = 0
  const idat = []
  while (off < buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.toString('ascii', off + 4, off + 8)
    const data = buf.subarray(off + 8, off + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
    } else if (type === 'IDAT') idat.push(data)
    else if (type === 'IEND') break
    off += 12 + len
  }
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const px = Buffer.alloc(width * height * 4)
  const stride = width * 4
  for (let y = 0; y < height; y++) {
    const srcRow = y * (stride + 1) + 1
    const dstRow = y * stride
    for (let x = 0; x < stride; x++) px[dstRow + x] = raw[srcRow + x]
  }
  return { width, height, px }
}

function resize({ width, height, px }, size) {
  const out = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0
      const x0 = Math.floor((x * width) / size)
      const x1 = Math.ceil(((x + 1) * width) / size)
      const y0 = Math.floor((y * height) / size)
      const y1 = Math.ceil(((y + 1) * height) / size)
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * width + sx) * 4
          const alpha = px[i + 3] / 255
          r += px[i] * alpha
          g += px[i + 1] * alpha
          b += px[i + 2] * alpha
          a += alpha
          n++
        }
      }
      const o = (y * size + x) * 4
      if (a > 0) {
        out[o] = Math.round(r / a)
        out[o + 1] = Math.round(g / a)
        out[o + 2] = Math.round(b / a)
        out[o + 3] = Math.round((a / n) * 255)
      }
    }
  }
  return out
}

function pngOf(size, rgba) {
  const rowLen = size * 4 + 1
  const raw = Buffer.alloc(rowLen * size)
  for (let y = 0; y < size; y++) {
    raw[y * rowLen] = 0
    rgba.copy(raw, y * rowLen + 1, y * size * 4, (y + 1) * size * 4)
  }

  let table = null
  const crc32 = (buf) => {
    if (!table) {
      table = new Int32Array(256)
      for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        table[n] = c
      }
    }
    let c = -1
    for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
    return (c ^ -1) >>> 0
  }

  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const t = Buffer.from(type, 'ascii')
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])))
    return Buffer.concat([len, t, data, crc])
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// ICO 内嵌 256/128/64/48/32/16 各尺寸
const png = readPng(src)
const sizes = [16, 32, 48, 64, 128, 256]
const images = sizes.map((s) => ({ size: s, data: pngOf(s, resize(png, s)) }))

const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2) // type icon
header.writeUInt16LE(images.length, 4)

const entries = []
let offset = 6 + 16 * images.length
for (const img of images) {
  const e = Buffer.alloc(16)
  e[0] = img.size === 256 ? 0 : img.size
  e[1] = img.size === 256 ? 0 : img.size
  e[2] = 0
  e[3] = 0
  e.writeUInt16LE(1, 4)
  e.writeUInt16LE(32, 6)
  e.writeUInt32LE(img.data.length, 8)
  e.writeUInt32LE(offset, 12)
  offset += img.data.length
  entries.push(e)
}

fs.writeFileSync(
  process.argv[3],
  Buffer.concat([header, ...entries, ...images.map((i) => i.data)])
)
console.log('ico written with sizes', sizes.join(','))
