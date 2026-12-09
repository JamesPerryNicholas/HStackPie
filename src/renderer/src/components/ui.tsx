import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface MenuPosition {
  x: number
  y: number
}

/** 固定在指针位置的菜单 */
export function ContextMenu({
  pos,
  onClose,
  children
}: {
  pos: MenuPosition
  onClose: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [adjusted, setAdjusted] = useState(pos)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const x = Math.min(pos.x, window.innerWidth - rect.width - 8)
    const y = Math.min(pos.y, window.innerHeight - rect.height - 8)
    setAdjusted({ x: Math.max(8, x), y: Math.max(8, y) })
  }, [pos])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div ref={ref} className="menu" style={{ left: adjusted.x, top: adjusted.y }}>
      {children}
    </div>
  )
}

export function Modal({
  title,
  onClose,
  children,
  width = 540,
  footer,
  className,
  bodyClassName
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
  width?: number
  footer?: React.ReactNode
  className?: string
  bodyClassName?: string
}): React.JSX.Element {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-mask" onMouseDown={onClose}>
      <div
        className={`modal ${className ?? ''}`}
        style={{ width }}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
      >
        <div className="modal-head">
          <span>{title}</span>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </div>
        <div className={`modal-body ${bodyClassName ?? ''}`}>{children}</div>
        {footer && (
          <div className="modal-body modal-footer" style={{ paddingTop: 0 }}>
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

export const DB_COLORS = ['#4f8cff', '#45c46b', '#e0a83a', '#a982f5', '#40b9c8', '#f0605c', '#ec8ec4']

export function dbColor(seed: string, explicit?: string): string {
  if (explicit) return explicit
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
  return DB_COLORS[hash % DB_COLORS.length]
}
