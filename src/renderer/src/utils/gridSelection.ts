export interface MarqueeRect {
  left: number
  top: number
  width: number
  height: number
}

export interface Marquee {
  startX: number
  startY: number
  endX: number
  endY: number
}

export interface CardBox {
  id: string
  left: number
  top: number
  width: number
  height: number
}

export type ClickSelection = { kind: 'toggle' } | { kind: 'range'; ids: string[] } | { kind: 'single' }

export function clickSelection(
  ids: string[],
  lastClickedId: string | null,
  id: string,
  modifiers: { ctrl: boolean; shift: boolean }
): ClickSelection {
  if (modifiers.ctrl) return { kind: 'toggle' }
  if (modifiers.shift && lastClickedId) {
    const from = ids.indexOf(lastClickedId)
    const to = ids.indexOf(id)
    return from !== -1 && to !== -1
      ? { kind: 'range', ids: ids.slice(Math.min(from, to), Math.max(from, to) + 1) }
      : { kind: 'range', ids: [] }
  }
  return { kind: 'single' }
}

export function marqueeRectOf(marquee: Marquee): MarqueeRect {
  return {
    left: Math.min(marquee.startX, marquee.endX),
    top: Math.min(marquee.startY, marquee.endY),
    width: Math.abs(marquee.endX - marquee.startX),
    height: Math.abs(marquee.endY - marquee.startY)
  }
}

/** A drag shorter than this in both directions is a click, not a selection */
export function isMarqueeClick(rect: MarqueeRect): boolean {
  return rect.width < 5 && rect.height < 5
}

export function cardsInMarquee(rect: MarqueeRect, cards: CardBox[]): Set<string> {
  const hits = new Set<string>()
  const right = rect.left + rect.width
  const bottom = rect.top + rect.height
  for (const card of cards) {
    if (!card.id) continue
    if (card.left < right && card.left + card.width > rect.left && card.top < bottom && card.top + card.height > rect.top) {
      hits.add(card.id)
    }
  }
  return hits
}
