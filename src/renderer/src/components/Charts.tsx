import React, { useMemo, useState } from 'react'
import { BarChart3, LineChart, PieChart } from 'lucide-react'

type Row = Record<string, unknown>

export type ChartKind = 'bar' | 'line' | 'pie'

interface ColumnProfile {
  name: string
  kind: 'number' | 'category' | 'time' | 'text'
  distinct: number
}

/** 推断每一列的类型与基数，用于推荐图表 */
function profileColumns(rows: Row[], columns: string[]): ColumnProfile[] {
  const total = rows.length
  return columns.map((name) => {
    let numeric = 0
    let timeLike = 0
    let checked = 0
    const distinct = new Set<string>()
    for (const r of rows) {
      const v = r[name]
      if (v === null || v === undefined) continue
      checked += 1
      if (distinct.size < 200) distinct.add(String(v))
      const s = String(v)
      if (typeof v === 'number' || (/^-?\d+(\.\d+)?$/.test(s) && s.length < 18)) numeric += 1
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) timeLike += 1
    }
    let kind: ColumnProfile['kind'] = 'text'
    if (checked > 0 && timeLike / checked > 0.8) {
      kind = 'time'
    } else if (checked > 0 && numeric / checked > 0.8) {
      kind = 'number'
    } else if (distinct.size > 0 && distinct.size <= Math.max(3, Math.min(24, Math.ceil(total * 0.7)))) {
      // 重复度高的非数值列当作分类维度（如 status / city）
      kind = 'category'
    }
    return { name, kind, distinct: distinct.size }
  })
}

/** 根据列分布推荐一个默认图表；不可视化时返回 null */
export function recommendChart(
  rows: Row[],
  columns: string[]
): { kind: ChartKind; x: string; y: string } | null {
  if (rows.length === 0 || columns.length < 2 || rows.length > 500) return null
  const profiles = profileColumns(rows, columns)
  const numeric = profiles.filter((p) => p.kind === 'number')
  const time = profiles.filter((p) => p.kind === 'time')
  const category = profiles.filter((p) => p.kind === 'category')
  const measure = numeric[0]

  if (time.length > 0 && measure) return { kind: 'line', x: time[0].name, y: measure.name }
  if (category.length > 0 && measure) {
    const dim = category[0]
    const usePie = dim.distinct <= 7 && profiles.filter((p) => p.kind === 'number').length === 1
    return { kind: usePie ? 'pie' : 'bar', x: dim.name, y: measure.name }
  }
  return null
}

export function ChartableColumns(rows: Row[], columns: string[]): ColumnProfile[] {
  return profileColumns(rows, columns)
}

const PALETTE = ['#8b7cf8', '#4fd18b', '#eab155', '#5ccfd6', '#f2706f', '#e98bc6', '#9a9aa6']

export function ChartView({
  rows,
  columns
}: {
  rows: Row[]
  columns: string[]
}): React.JSX.Element {
  const profiles = useMemo(() => profileColumns(rows, columns), [rows, columns])
  const recommendation = useMemo(() => recommendChart(rows, columns), [rows, columns])

  const numericCols = profiles.filter((p) => p.kind === 'number').map((p) => p.name)
  const dimCols = profiles
    .filter((p) => p.kind === 'category' || p.kind === 'time' || p.kind === 'text')
    .map((p) => p.name)
  // 维度优先选分类/时间列，实在没有才退回任意列
  const preferredDim =
    profiles.find((p) => p.kind === 'time')?.name ??
    profiles.find((p) => p.kind === 'category')?.name ??
    dimCols[0] ??
    columns.find((c) => !numericCols.includes(c)) ??
    columns[0]

  const [kind, setKind] = useState<ChartKind>(recommendation?.kind ?? 'bar')
  const [xCol, setXCol] = useState(recommendation?.x ?? preferredDim)
  const [yCol, setYCol] = useState(recommendation?.y ?? numericCols[0] ?? columns[1] ?? columns[0])

  if (numericCols.length === 0) {
    return (
      <div className="chart-empty">
        <BarChart3 size={18} />
        <span>结果里没有数值列，无法绘制图表</span>
      </div>
    )
  }

  const points = rows
    .slice(0, 60)
    .map((r) => {
      const raw = r[yCol]
      const y = typeof raw === 'number' ? raw : Number(raw)
      return { label: String(r[xCol] ?? ''), value: Number.isFinite(y) ? y : 0 }
    })
    .filter((p) => Number.isFinite(p.value))

  const kinds: Array<{ kind: ChartKind; label: string; icon: React.ReactNode }> = [
    { kind: 'bar', label: '柱状', icon: <BarChart3 size={11} /> },
    { kind: 'line', label: '折线', icon: <LineChart size={11} /> },
    { kind: 'pie', label: '占比', icon: <PieChart size={11} /> }
  ]

  return (
    <div className="chart-view">
      <div className="chart-toolbar">
        <div className="chart-kinds">
          {kinds.map((k) => (
            <button
              key={k.kind}
              className={`chart-kind ${kind === k.kind ? 'on' : ''}`}
              onClick={() => setKind(k.kind)}
              title={k.label}
            >
              {k.icon}
              {k.label}
            </button>
          ))}
        </div>
        <div className="chart-picks">
          <label>
            维度
            <select value={xCol} onChange={(e) => setXCol(e.target.value)}>
              {columns.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label>
            数值
            <select value={yCol} onChange={(e) => setYCol(e.target.value)}>
              {numericCols.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="spacer" />
        <span className="chart-meta">
          {points.length} 个数据点{rows.length > 60 ? '（只显示前 60 行）' : ''}
        </span>
      </div>

      <div className="chart-canvas">
        {points.length === 0 ? (
          <div className="chart-empty">
            <BarChart3 size={18} />
            <span>所选列没有可绘制的数值</span>
          </div>
        ) : kind === 'pie' ? (
          <PieChartSvg points={points} />
        ) : kind === 'line' ? (
          <LineChartSvg points={points} />
        ) : (
          <BarChartSvg points={points} />
        )}
      </div>
    </div>
  )
}

interface Point {
  label: string
  value: number
}

const W = 720
const H = 300
const PAD = { top: 18, right: 18, bottom: 46, left: 58 }

function niceMax(v: number): number {
  if (v <= 0) return 1
  const mag = Math.pow(10, Math.floor(Math.log10(v)))
  const norm = v / mag
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10
  return step * mag
}

function axes(points: Point[]): {
  max: number
  ticks: number[]
  plotW: number
  plotH: number
} {
  const max = niceMax(Math.max(...points.map((p) => Math.abs(p.value)), 0))
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => max * t)
  return { max, ticks, plotW: W - PAD.left - PAD.right, plotH: H - PAD.top - PAD.bottom }
}

function axisY({ max, ticks, plotW, plotH }: ReturnType<typeof axes>): React.JSX.Element {
  return (
    <g>
      {ticks.map((t, i) => {
        const y = PAD.top + plotH - (t / max) * plotH
        return (
          <g key={i}>
            <line
              x1={PAD.left}
              x2={PAD.left + plotW}
              y1={y}
              y2={y}
              stroke="rgba(255,255,255,0.055)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 9}
              y={y + 3.5}
              textAnchor="end"
              fontSize={10}
              fill="#6b6b75"
              fontFamily="var(--mono)"
            >
              {fmtTick(t)}
            </text>
          </g>
        )
      })}
    </g>
  )
}

function fmtTick(v: number): string {
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(1)}M`
  if (Math.abs(v) >= 1e3) return `${(v / 1e3).toFixed(1)}k`
  if (Number.isInteger(v)) return String(v)
  return v.toFixed(2)
}

/** 底部维度标签：点太多时自动抽稀 */
function axisXLabels(points: Point[], plotW: number): React.JSX.Element {
  const maxLabels = Math.max(3, Math.floor(plotW / 64))
  const step = Math.ceil(points.length / maxLabels)
  const band = plotW / points.length
  return (
    <g>
      {points.map((p, i) => {
        if (i % step !== 0 && i !== points.length - 1) return null
        const cx = PAD.left + band * i + band / 2
        return (
          <text
            key={i}
            x={cx}
            y={PAD.top + (H - PAD.top - PAD.bottom) + 17}
            textAnchor="middle"
            fontSize={10}
            fill="#6b6b75"
          >
            {truncate(p.label, 9)}
          </text>
        )
      })}
    </g>
  )
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

function BarChartSvg({ points }: { points: Point[] }): React.JSX.Element {
  const a = axes(points)
  const band = a.plotW / points.length
  // 数据点少时限制柱宽，避免一根柱子横跨半个画布
  const barW = Math.max(10, Math.min(64, band * 0.55))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img">
      {axisY(a)}
      {points.map((p, i) => {
        const h = (Math.abs(p.value) / a.max) * a.plotH
        const x = PAD.left + band * i + (band - barW) / 2
        const y = PAD.top + a.plotH - h
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={barW}
            height={Math.max(h, 1)}
            rx={3}
            fill={PALETTE[i % PALETTE.length]}
            fillOpacity={0.92}
          >
            <title>{`${p.label}: ${fmtTick(p.value)}`}</title>
          </rect>
        )
      })}
      {axisXLabels(points, a.plotW)}
    </svg>
  )
}

function LineChartSvg({ points }: { points: Point[] }): React.JSX.Element {
  const a = axes(points)
  const band = a.plotW / Math.max(points.length - 1, 1)
  const xy = points.map((p, i) => ({
    x: PAD.left + band * i,
    y: PAD.top + a.plotH - (Math.abs(p.value) / a.max) * a.plotH,
    p
  }))
  const path = xy.map((n, i) => `${i === 0 ? 'M' : 'L'}${n.x.toFixed(1)},${n.y.toFixed(1)}`).join(' ')
  const area = `${path} L${xy[xy.length - 1].x.toFixed(1)},${PAD.top + a.plotH} L${xy[0].x.toFixed(1)},${PAD.top + a.plotH} Z`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img">
      <defs>
        <linearGradient id="line-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={PALETTE[0]} stopOpacity="0.22" />
          <stop offset="100%" stopColor={PALETTE[0]} stopOpacity="0" />
        </linearGradient>
      </defs>
      {axisY(a)}
      <path d={area} fill="url(#line-fill)" />
      <path d={path} fill="none" stroke={PALETTE[0]} strokeWidth={1.75} strokeLinejoin="round" />
      {xy.map((n, i) => (
        <circle key={i} cx={n.x} cy={n.y} r={2.6} fill="var(--bg-base)" stroke={PALETTE[0]} strokeWidth={1.5}>
          <title>{`${n.p.label}: ${fmtTick(n.p.value)}`}</title>
        </circle>
      ))}
      {axisXLabels(points, a.plotW)}
    </svg>
  )
}

function PieChartSvg({ points }: { points: Point[] }): React.JSX.Element {
  // 合并小切片，避免图例爆炸
  const sorted = [...points].sort((x, y) => Math.abs(y.value) - Math.abs(x.value))
  const top = sorted.slice(0, 7)
  const rest = sorted.slice(7)
  const data = rest.length
    ? [...top, { label: `其他 ${rest.length} 项`, value: rest.reduce((s, p) => s + Math.abs(p.value), 0) }]
    : top
  const total = data.reduce((s, p) => s + Math.abs(p.value), 0) || 1

  const cx = 170
  const cy = H / 2
  const r = 92
  const inner = 56

  let angle = -Math.PI / 2
  const arcs = data.map((p, i) => {
    const slice = (Math.abs(p.value) / total) * Math.PI * 2
    const start = angle
    const end = angle + slice
    angle = end
    const large = slice > Math.PI ? 1 : 0
    const p0 = [cx + r * Math.cos(start), cy + r * Math.sin(start)]
    const p1 = [cx + r * Math.cos(end), cy + r * Math.sin(end)]
    const i0 = [cx + inner * Math.cos(end), cy + inner * Math.sin(end)]
    const i1 = [cx + inner * Math.cos(start), cy + inner * Math.sin(start)]
    const d = [
      `M${p0[0].toFixed(2)},${p0[1].toFixed(2)}`,
      `A${r},${r} 0 ${large} 1 ${p1[0].toFixed(2)},${p1[1].toFixed(2)}`,
      `L${i0[0].toFixed(2)},${i0[1].toFixed(2)}`,
      `A${inner},${inner} 0 ${large} 0 ${i1[0].toFixed(2)},${i1[1].toFixed(2)}`,
      'Z'
    ].join(' ')
    return { d, color: PALETTE[i % PALETTE.length], label: p.label, value: p.value, pct: (Math.abs(p.value) / total) * 100 }
  })

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img">
      <g>
        {arcs.map((a, i) => (
          <path key={i} d={a.d} fill={a.color} stroke="var(--bg-canvas)" strokeWidth={1}>
            <title>{`${a.label}: ${fmtTick(a.value)} (${a.pct.toFixed(1)}%)`}</title>
          </path>
        ))}
      </g>
      <g transform={`translate(${Math.round(cx)}, ${Math.round(cy)})`}>
        <text textAnchor="middle" y={-4} fontSize={10.5} fill="#6b6b75">
          合计
        </text>
        <text textAnchor="middle" y={14} fontSize={15} fontWeight={650} fill="#ededf0" fontFamily="var(--mono)">
          {fmtTick(total)}
        </text>
      </g>
      <g transform="translate(330, 52)">
        {arcs.map((a, i) => (
          <g key={i} transform={`translate(0, ${i * 27})`}>
            <rect width={9} height={9} rx={2} y={2} fill={a.color} />
            <text x={16} y={10} fontSize={11.5} fill="#a1a1aa">
              {truncate(a.label, 18)}
            </text>
            <text x={150} y={10} fontSize={11.5} fill="#ededf0" textAnchor="end" fontFamily="var(--mono)">
              {a.pct.toFixed(1)}%
            </text>
          </g>
        ))}
      </g>
    </svg>
  )
}
