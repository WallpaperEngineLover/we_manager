// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PromptDialog from './PromptDialog'

function Dialog({ onCancel = vi.fn<() => void>(), disabledFirst = false }: { onCancel?: () => void; disabledFirst?: boolean }) {
  return (
    <PromptDialog title="Title" onCancel={onCancel}>
      <button disabled={disabledFirst}>first</button>
      <button>last</button>
    </PromptDialog>
  )
}

describe('PromptDialog', () => {
  it('is a labelled modal dialog and takes the focus', () => {
    render(<Dialog />)
    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('aria-labelledby')).toBe(screen.getByText('Title').id)
    expect(screen.getByText('Title').id).not.toBe('')
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(dialog)
  })

  it('cancels with Escape and by clicking the backdrop, but not by clicking inside', () => {
    const onCancel = vi.fn<() => void>()
    render(<Dialog onCancel={onCancel} />)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(screen.getByRole('dialog'), { button: 0 })
    expect(onCancel).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(screen.getByRole('dialog').parentElement!, { button: 0 })
    expect(onCancel).toHaveBeenCalledTimes(2)
    fireEvent.mouseDown(screen.getByRole('dialog').parentElement!, { button: 2 })
    expect(onCancel).toHaveBeenCalledTimes(2)
  })

  it('keeps Tab inside the dialog', () => {
    render(<Dialog />)
    const [first, last] = [screen.getByText('first'), screen.getByText('last')]
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('skips disabled buttons when wrapping', () => {
    render(<Dialog disabledFirst />)
    const last = screen.getByText('last')
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(last)
  })

  it('catches Escape and Tab pressed while the focus is outside the dialog', () => {
    const onCancel = vi.fn<() => void>()
    const outside = document.createElement('button')
    document.body.append(outside)
    render(<Dialog onCancel={onCancel} />)
    outside.focus()
    fireEvent.keyDown(outside, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByText('first'))
    outside.focus()
    fireEvent.keyDown(outside, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    outside.remove()
  })

  it('gives the focus back when it closes', () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const { unmount } = render(<Dialog />)
    expect(document.activeElement).not.toBe(opener)
    unmount()
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })
})
