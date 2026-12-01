import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

const FOCUSABLE = 'button, select, input, a, [tabindex]:not([tabindex="-1"])'

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hasAttribute('disabled'))
}

// Tab wraps around inside the dialog: where the focus has to go, null when the browser's own step is right
function tabTarget(items: HTMLElement[], active: Element | null, shift: boolean): HTMLElement | null {
  if (items.length === 0) return null
  const first = items[0]
  const last = items[items.length - 1]
  if (shift && active === first) return last
  if (!shift && active === last) return first
  return null
}

export default function PromptDialog({ titleId, onCancel, children }: { titleId: string; onCancel: () => void; children: ReactNode }) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const [returnFocus] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))

  // a disabled default button leaves the focus outside, where Escape and the grid's shortcuts would bypass the dialog
  useEffect(() => {
    if (!dialogRef.current?.contains(document.activeElement)) dialogRef.current?.focus()
    return () => { returnFocus?.focus() }
  }, [returnFocus])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const root = dialogRef.current
      if (!root || (e.target instanceof Node && root.contains(e.target))) return
      e.stopImmediatePropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancel()
      } else if (e.key === 'Tab') {
        e.preventDefault()
        focusables(root)[0]?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => { window.removeEventListener('keydown', onKey, true) }
  }, [onCancel])

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
      return
    }
    if (e.key !== 'Tab' || !dialogRef.current) return
    const target = tabTarget(focusables(dialogRef.current), document.activeElement, e.shiftKey)
    if (target) {
      e.preventDefault()
      target.focus()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-8"
      onMouseDown={(e) => {
        if (e.button === 0 && e.target === e.currentTarget) onCancel()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="w-full max-w-sm rounded-xl border border-fg/10 bg-popup p-4 shadow-2xl"
      >
        {children}
      </div>
    </div>
  )
}
