import { useLayoutEffect, useState, type RefObject } from 'react'
import { clamp } from '../utils/math'

const PADDING = 8

interface Point {
  x: number
  y: number
}

export function useClampedPosition(
  ref: RefObject<HTMLElement | null>,
  point: Point
): Point {
  const [result, setResult] = useState<{ raw: Point; clamped: Point } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const place = (): void => {
      const rect = el.getBoundingClientRect()
      const maxX = window.innerWidth - rect.width - PADDING
      const maxY = window.innerHeight - rect.height - PADDING
      setResult({
        raw: point,
        clamped: {
          x: clamp(point.x, PADDING, maxX),
          y: clamp(point.y, PADDING, maxY)
        }
      })
    }
    place()
    // entries can still be added once their data arrives
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(place)
    observer.observe(el)
    return () => { observer.disconnect() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, point.x, point.y])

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
  active: boolean
): SubmenuPlacement {
  const [placement, setPlacement] = useState<SubmenuPlacement>(INITIAL_PLACEMENT)

  useLayoutEffect(() => {
    if (!active) return
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const room = window.innerHeight - PADDING * 2
    const height = Math.min(rect.height, room)
    const shiftY = Math.min(0, window.innerHeight - PADDING - (rect.top + height))
    setPlacement({
      side: rect.right > window.innerWidth - PADDING ? 'left' : 'right',
      shiftY: Math.max(shiftY, PADDING - rect.top),
      maxHeight: rect.height > room ? room : undefined
    })
    return () => { setPlacement(INITIAL_PLACEMENT) }
  }, [ref, active])

  return placement
}
