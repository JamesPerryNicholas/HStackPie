import React, { useEffect, useRef } from 'react'
import {
  createGalaxyEngine,
  EFFORT_LEVELS,
  type EffortLevelName,
  type GalaxyEngine
} from '../lib/galaxy-engine'

export type { EffortLevelName }

export interface GalaxyEffortSliderProps {
  /** 受控档位 0–5，对应 Low…Galaxy */
  value?: number
  /** 覆盖系统 prefers-reduced-motion */
  reducedMotion?: boolean
  height?: number
  /** 允许放大的上限，默认 1 */
  maxScale?: number
  onChange?: (value: number, level: EffortLevelName) => void
  className?: string
}

/**
 * 脑形思考强度滑块：档位越高脑褶越多，Galaxy 档放出像素与放射粒子。
 * 只承载本地设置，不发起真实推理请求。
 */
export function GalaxyEffortSlider({
  value = 0,
  reducedMotion,
  height,
  maxScale,
  onChange,
  className
}: GalaxyEffortSliderProps): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<GalaxyEngine | null>(null)
  const changeRef = useRef(onChange)
  changeRef.current = onChange

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const engine = createGalaxyEngine(host, {
      value: changeRef.current ? value : value,
      reducedMotion,
      height,
      maxScale
    })
    engineRef.current = engine

    const onEffort = (e: Event): void => {
      const detail = (e as CustomEvent<{ value: number; level: EffortLevelName }>).detail
      changeRef.current?.(detail.value, detail.level)
    }
    host.addEventListener('effort-change', onEffort)

    return () => {
      host.removeEventListener('effort-change', onEffort)
      engine.destroy()
      engineRef.current = null
    }
    // 仅挂载一次，后续通过下方 effect 同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    engineRef.current?.setValue(value)
  }, [value])

  useEffect(() => {
    engineRef.current?.setReducedMotion(reducedMotion)
  }, [reducedMotion])

  return (
    <div
      ref={hostRef}
      className={`ge-host ${className ?? ''}`}
      style={height ? { ['--ge-height' as string]: `${height}px` } : undefined}
    />
  )
}

export { EFFORT_LEVELS }
