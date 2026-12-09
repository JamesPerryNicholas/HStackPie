import React, { useEffect, useState } from 'react'

/**
 * 一束流光沿容器边缘游走，用于标记"正在工作"的区域。
 * 用 conic-gradient + mask 实现，不依赖 WebGL 或第三方运行时。
 */
export function BorderBeam({
  active,
  color = 'var(--accent-hi)',
  durationMs = 3600,
  radius = 8
}: {
  active: boolean
  color?: string
  durationMs?: number
  radius?: number
}): React.JSX.Element | null {
  if (!active) return null
  return (
    <span
      className="border-beam"
      aria-hidden
      style={{
        borderRadius: radius,
        animationDuration: `${durationMs}ms`,
        ['--beam-color' as string]: color
      }}
    />
  )
}

/**
 * 三点呼吸：AI 思考/执行中的轻量状态指示。
 * 每一拍的相位错开，整体保持低频，避免抢注意力。
 */
export function ThinkingDots({
  label,
  tone = 'violet'
}: {
  label?: string
  tone?: 'violet' | 'accent'
}): React.JSX.Element {
  return (
    <span className={`thinking-dots ${tone}`}>
      <span className="td-dot" />
      <span className="td-dot" />
      <span className="td-dot" />
      {label && <span className="td-label">{label}</span>}
    </span>
  )
}

/**
 * 环形进度：把 0-100 的值画成一段弧，用于查询耗时这类短时任务。
 * 少于 120ms 的任务不显示，避免闪烁。
 */
export function ProgressRing({
  value,
  size = 14,
  stroke = 2
}: {
  value: number
  size?: number
  stroke?: number
}): React.JSX.Element {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = Math.max(0, Math.min(100, value))
  return (
    <svg width={size} height={size} className="progress-ring" viewBox={`0 0 ${size} ${size}`}>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="rgba(255,255,255,0.1)"
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--accent-hi)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c - (pct / 100) * c}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset 0.25s ease' }}
      />
    </svg>
  )
}

/**
 * 数字滚动：值变化时做一个短促的过渡，只用于统计类数字。
 */
export function AnimatedNumber({
  value,
  durationMs = 320
}: {
  value: number
  durationMs?: number
}): React.JSX.Element {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    const from = shown
    if (from === value) return
    const start = performance.now()
    let raf = 0
    const tick = (now: number): void => {
      const t = Math.min(1, (now - start) / durationMs)
      const eased = 1 - Math.pow(1 - t, 3)
      setShown(from + (value - from) * eased)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, durationMs])
  return <span>{Number.isInteger(value) ? Math.round(shown) : shown.toFixed(1)}</span>
}
