import fs from 'node:fs'
import path from 'node:path'

const root = 'D:/H StackPie'
const dest = 'D:/StackPieApp/app/node_modules'
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const prod = Object.keys(pkg.dependencies ?? {})

const seen = new Set()
function walk(name, depth) {
  if (depth > 6) return
  const dir = path.join(root, 'node_modules', name)
  if (!fs.existsSync(dir) || seen.has(dir)) return
  seen.add(dir)
  let p
  try {
    p = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  } catch {
    return
  }
  for (const d of Object.keys(p.dependencies ?? {})) walk(d, depth + 1)
}
for (const p of prod) walk(p, 0)

fs.rmSync(dest, { recursive: true, force: true })
let n = 0
for (const src of seen) {
  const rel = path.relative(path.join(root, 'node_modules'), src)
  const dst = path.join(dest, rel)
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.cpSync(src, dst, { recursive: true })
  n++
}
console.log('copied', n, 'packages')
