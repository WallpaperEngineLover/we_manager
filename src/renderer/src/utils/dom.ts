import type { KeyboardEvent } from 'react'

export function isEditingText(): boolean {
  const active = document.activeElement
  return !!active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
}

export function blurOnEnter(e: KeyboardEvent<HTMLInputElement>): void {
  if (e.key === 'Enter') e.currentTarget.blur()
}

const RANGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])

export function isRangeKey(key: string): boolean {
  return RANGE_KEYS.has(key)
}
