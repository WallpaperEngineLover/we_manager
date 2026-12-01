import { useLayoutEffect, useState, type RefObject } from 'react'
import { clamp } from '../utils/math'

export interface Point {
  x: number
  y: number
}

export function useClampedPosition(
  ref: RefObject<HTMLElement | null>,
  point: Point | null | undefined,
  padding = 8
): Point | null {
  const [result, setResult] = useState<{ raw: Point; clamped: Point } | null>(null)

  useLayoutEffect(() => {
    if (!point) return
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const maxX = window.innerWidth - rect.width - padding
    const maxY = window.innerHeight - rect.height - padding
    setResult({
      raw: point,
      clamped: {
        x: clamp(point.x, padding, maxX),
        y: clamp(point.y, padding, maxY)
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, point?.x, point?.y, padding])

  if (!point) return null
  if (result && result.raw.x === point.x && result.raw.y === point.y) return result.clamped
  return point
}

 interface SubmenuPlacement {
  side: 'left' | 'right'
  shiftY: number
  maxHeight?: number
}

const INITIAL_PLACEMENT: SubmenuPlacement = { side: 'right', shiftY: 0 }

export function useSubmenuPlacement(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  padding = 8
): SubmenuPlacement {
  const [placement, setPlacement] = useState<SubmenuPlacement>(INITIAL_PLACEMENT)

  useLayoutEffect(() => {
    if (!active) return
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const room = window.innerHeight - padding * 2
    const height = Math.min(rect.height, room)
    const shiftY = Math.min(0, window.innerHeight - padding - (rect.top + height))
    setPlacement({
      side: rect.right > window.innerWidth - padding ? 'left' : 'right',
      shiftY: Math.max(shiftY, padding - rect.top),
      maxHeight: rect.height > room ? room : undefined
    })
    return () => { setPlacement(INITIAL_PLACEMENT) }
  }, [ref, active, padding])

  return placement
}
