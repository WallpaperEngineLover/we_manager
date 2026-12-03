// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { t } from '../../i18n'
import PlayScreenPrompt, { askPlayScreen, type PlayScreenAnswer } from './PlayScreenPrompt'
import SpanScreensPrompt, { askSpanScreens } from './SpanScreensPrompt'

describe('askPlayScreen', () => {
  it('answers with all screens when no prompt is on the page', async () => {
    await expect(askPlayScreen(['A', 'B'])).resolves.toEqual({ screen: '*', always: false })
  })

  it('shows the dialog and answers with the chosen screen', async () => {
    render(<PlayScreenPrompt />)
    let answer!: Promise<PlayScreenAnswer | null>
    act(() => { answer = askPlayScreen(['A', 'B']) })
    const select = screen.getByRole('combobox') as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'B' } })
    fireEvent.click(screen.getByText(t('play.wallpaper')))
    await expect(answer).resolves.toEqual({ screen: 'B', always: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says when the choice should be kept, and starts unticked every time', async () => {
    render(<PlayScreenPrompt />)
    let answer!: Promise<PlayScreenAnswer | null>
    act(() => { answer = askPlayScreen(['A', 'B']) })
    fireEvent.click(screen.getByLabelText(t('playScreen.always')))
    fireEvent.click(screen.getByText(t('play.wallpaper')))
    await expect(answer).resolves.toEqual({ screen: '*', always: true })
    act(() => { answer = askPlayScreen(['A', 'B']) })
    expect((screen.getByLabelText(t('playScreen.always')) as HTMLInputElement).checked).toBe(false)
    fireEvent.click(screen.getByText(t('play.wallpaper')))
    await expect(answer).resolves.toEqual({ screen: '*', always: false })
  })

  it('answers null when cancelled, by button or Escape', async () => {
    render(<PlayScreenPrompt />)
    let answer!: Promise<PlayScreenAnswer | null>
    act(() => { answer = askPlayScreen(['A', 'B']) })
    fireEvent.click(screen.getByText(t('common.cancel')))
    await expect(answer).resolves.toBeNull()
    act(() => { answer = askPlayScreen(['A', 'B']) })
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await expect(answer).resolves.toBeNull()
  })

  it('cancels a question that is still open when a new one comes', async () => {
    render(<PlayScreenPrompt />)
    let first!: Promise<PlayScreenAnswer | null>
    act(() => { first = askPlayScreen(['A', 'B']) })
    act(() => { void askPlayScreen(['C', 'D']) })
    await expect(first).resolves.toBeNull()
  })

  it('answers null for a question that was open when the page went away', async () => {
    const { unmount } = render(<PlayScreenPrompt />)
    let answer!: Promise<PlayScreenAnswer | null>
    act(() => { answer = askPlayScreen(['A', 'B']) })
    unmount()
    await expect(answer).resolves.toBeNull()
    await expect(askPlayScreen(['A'])).resolves.toEqual({ screen: '*', always: false })
  })
})

describe('askSpanScreens', () => {
  it('answers null when no prompt is on the page', async () => {
    await expect(askSpanScreens(['A', 'B'])).resolves.toBeNull()
  })

  it('needs two screens before it can apply, and answers with them in order', async () => {
    render(<SpanScreensPrompt />)
    let answer!: Promise<string[] | null>
    act(() => { answer = askSpanScreens(['A', 'B', 'C'], ['A']) })
    const apply = screen.getByText(t('span.apply')) as HTMLButtonElement
    expect(apply.disabled).toBe(true)
    expect(screen.getByText(t('span.needsTwo'))).toBeTruthy()
    fireEvent.click(screen.getByLabelText('C'))
    expect(apply.disabled).toBe(false)
    fireEvent.click(apply)
    await expect(answer).resolves.toEqual(['A', 'C'])
  })

  it('starts with every screen checked by default, and drops unknown ones', async () => {
    render(<SpanScreensPrompt />)
    let answer!: Promise<string[] | null>
    act(() => { answer = askSpanScreens(['A', 'B']) })
    expect((screen.getByLabelText('A') as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByText(t('span.apply')))
    await expect(answer).resolves.toEqual(['A', 'B'])
    act(() => { answer = askSpanScreens(['A', 'B'], ['B', 'ghost']) })
    expect((screen.getByLabelText('A') as HTMLInputElement).checked).toBe(false)
    fireEvent.click(screen.getByText(t('common.cancel')))
    await expect(answer).resolves.toBeNull()
  })

  it('unchecks a screen again', () => {
    render(<SpanScreensPrompt />)
    act(() => { void askSpanScreens(['A', 'B', 'C']) })
    fireEvent.click(screen.getByLabelText('C'))
    expect((screen.getByLabelText('C') as HTMLInputElement).checked).toBe(false)
  })
})
