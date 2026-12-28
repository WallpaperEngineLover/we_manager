import { useRef, useState, useCallback, type Dispatch, type SetStateAction } from 'react'
import { cardsInMarquee, isMarqueeClick, marqueeRectOf, type CardBox, type Marquee } from '../utils/gridSelection'
import { createStore } from './externalStore'

// a store and not state of the view: only the overlay is drawn again while the mouse moves
const createMarqueeStore = () => createStore<{ drawn: Marquee | null }>({ drawn: null })
export type MarqueeStore = ReturnType<typeof createMarqueeStore>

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

// a press on the scrollbar arrives as one on its container
function onScrollbar(container: HTMLElement, e: React.MouseEvent): boolean {
  const width = container.offsetWidth - container.clientWidth
  return width > 0 && e.clientX >= container.getBoundingClientRect().right - width
}

export function useMarquee(dataAttr: string, setSelectedIds: Dispatch<SetStateAction<Set<string>>>) {
  const [marquee] = useState(createMarqueeStore)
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
      if ((e.target as HTMLElement).closest(`[${dataAttr}], button, input, select, a, label`)) return
      if (e.button !== 0 || (gridRef.current && onScrollbar(gridRef.current, e))) return

      const point = gridPoint(e)
      if (!point) return

      marqueeActive.current = true
      marquee.update({ drawn: { startX: point.x, startY: point.y, endX: point.x, endY: point.y } })
      if (!e.ctrlKey && !e.metaKey) setSelectedIds(new Set())
    },
    [marquee, dataAttr, gridPoint, setSelectedIds]
  )

  const handleMarqueeMove = useCallback(
    (e: React.MouseEvent) => {
      const { drawn } = marquee.get()
      if (!marqueeActive.current || !drawn) return
      const point = gridPoint(e)
      if (point) marquee.update({ drawn: { ...drawn, endX: point.x, endY: point.y } })
    },
    [marquee, gridPoint]
  )

  const handleMarqueeEnd = useCallback(() => {
    const { drawn } = marquee.get()
    if (!marqueeActive.current || !drawn) return
    marqueeActive.current = false

    const container = gridRef.current
    if (!container) return

    marquee.update({ drawn: null })
    const rect = marqueeRectOf(drawn)
    if (isMarqueeClick(rect)) return

    const hits = cardsInMarquee(rect, cardBoxes(container, dataAttr))
    setSelectedIds((prev) => {
      const next = new Set(prev)
      hits.forEach((id) => next.add(id))
      return next
    })
  }, [marquee, dataAttr, setSelectedIds])

  return {
    marquee,
    containerProps: {
      ref: gridRef,
      onMouseDown: handleMarqueeStart,
      onMouseMove: handleMarqueeMove,
      onMouseUp: handleMarqueeEnd,
      onMouseLeave: handleMarqueeEnd
    }
  }
}
