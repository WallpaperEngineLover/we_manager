import { useCallback, useRef } from 'react'

const MAX_GAP_MS = 500
const MAX_MOVE_PX = 5

/**
 * The first click opens the sidebar and the cards move, so the second one can land on another card or a sidebar button.
 * It belongs to the first one's card as long as the pointer stayed where it was
 */
export function useDoubleClick(onDoubleClick: (id: string) => void) {
  const first = useRef<{ id: string; x: number; y: number; at: number } | null>(null)

  const noteClick = useCallback((id: string, e: React.MouseEvent): void => {
    first.current = { id, x: e.clientX, y: e.clientY, at: e.timeStamp }
  }, [])

  function onClickCapture(e: React.MouseEvent): void {
    const start = first.current
    first.current = null
    if (!start || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.timeStamp - start.at > MAX_GAP_MS || Math.hypot(e.clientX - start.x, e.clientY - start.y) > MAX_MOVE_PX) return
    e.preventDefault()
    e.stopPropagation()
    onDoubleClick(start.id)
  }

  return { noteClick, onClickCapture }
}
