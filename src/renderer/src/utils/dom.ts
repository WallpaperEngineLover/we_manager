import type { KeyboardEvent } from 'react'

const NOT_TEXT = new Set(['checkbox', 'radio', 'range', 'color', 'button', 'submit', 'reset', 'file'])

export function isEditingText(): boolean {
  const active = document.activeElement
  if (active instanceof HTMLInputElement) return !NOT_TEXT.has(active.type)
  return active?.tagName === 'TEXTAREA'
}

/** A modal is open (every one carries role="dialog"); `except` leaves out dialogs matching that selector */
export function isDialogOpen(except?: string): boolean {
  return document.querySelector(except ? `[role="dialog"]:not(${except})` : '[role="dialog"]') !== null
}

export function blurOnEnter(e: KeyboardEvent<HTMLInputElement>): void {
  if (e.key === 'Enter') e.currentTarget.blur()
}

const RANGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])

export function isRangeKey(key: string): boolean {
  return RANGE_KEYS.has(key)
}
