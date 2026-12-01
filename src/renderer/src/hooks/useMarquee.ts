import { useState, useRef, useCallback, type Dispatch, type SetStateAction } from 'react'
import { cardsInMarquee, isMarqueeClick, marqueeRectOf, type CardBox, type Marquee } from '../utils/gridSelection'

function cardBoxes(container: HTMLElement, dataAttr: string): CardBox[] {
  const containerRect = container.getBoundingClientRect()
  return [...container.querySelectorAll(`[${dataAttr}]`)].map((card) => {
    const cardRect = card.getBoundingClientRect()
    return {
      id: card.getAttribute(dataAttr) ?? '',
      left: cardRect.left - containerRect.left + container.scrollLeft,
      top: cardRect.top - containerRect.top + container.scrollTop,
      width: cardRect.width,
      height: cardRect.height
    }
  })
}

export function useMarquee(dataAttr: string, setSelectedIds: Dispatch<SetStateAction<Set<string>>>) {
  const [marquee, setMarquee] = useState<Marquee | null>(null)
  const marqueeActive = useRef(false)
  const gridRef = useRef<HTMLDivElement>(null)

  const gridPoint = useCallback((e: React.MouseEvent) => {
    const container = gridRef.current
    if (!container) return null
    const rect = container.getBoundingClientRect()
    return { x: e.clientX - rect.left + container.scrollLeft, y: e.clientY - rect.top + container.scrollTop }
  }, [])

  const handleMarqueeStart = useCallback(
    (e: React.MouseEvent) => {
      if ((e.target as HTMLElement).closest(`[${dataAttr}]`)) return
      if (e.button !== 0) return

      const point = gridPoint(e)
      if (!point) return

      marqueeActive.current = true
      setMarquee({ startX: point.x, startY: point.y, endX: point.x, endY: point.y })
      if (!e.ctrlKey && !e.metaKey) setSelectedIds(new Set())
    },
    [dataAttr, gridPoint, setSelectedIds]
  )

  const handleMarqueeMove = useCallback(
    (e: React.MouseEvent) => {
      if (!marqueeActive.current || !marquee) return
      const point = gridPoint(e)
      if (!point) return
      setMarquee((prev) => (prev ? { ...prev, endX: point.x, endY: point.y } : null))
    },
    [marquee, gridPoint]
  )

  const handleMarqueeEnd = useCallback(() => {
    if (!marqueeActive.current || !marquee) return
    marqueeActive.current = false

    const container = gridRef.current
    if (!container) return

    const rect = marqueeRectOf(marquee)
    if (isMarqueeClick(rect)) {
      setMarquee(null)
      return
    }

    const hits = cardsInMarquee(rect, cardBoxes(container, dataAttr))
    setSelectedIds((prev) => {
      const next = new Set(prev)
      hits.forEach((id) => next.add(id))
      return next
    })
    setMarquee(null)
  }, [marquee, dataAttr, setSelectedIds])

  return {
    marqueeRect: marquee ? marqueeRectOf(marquee) : null,
    containerProps: {
      ref: gridRef,
      onMouseDown: handleMarqueeStart,
      onMouseMove: handleMarqueeMove,
      onMouseUp: handleMarqueeEnd,
      onMouseLeave: handleMarqueeEnd
    }
  }
}
