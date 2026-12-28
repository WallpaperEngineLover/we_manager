// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { formatVideoTimeExact } from '@shared/videoTrim'
import { t } from '../../i18n'
import CutRangesEditor, { cutProblem, parseParts, partsFromRanges } from './CutRangesEditor'

const part = (start: string, end: string) => ({ start, end })

function setup(parts = [part('0:00', '0:10')], extra: { duration?: number; previewUrl?: string | null } = {}) {
  const onChange = vi.fn<(parts: { start: string; end: string }[]) => void>()
  const view = render(<CutRangesEditor parts={parts} duration={extra.duration ?? 60} previewUrl={extra.previewUrl ?? null} onChange={onChange} />)
  return { onChange, ...view }
}

describe('the text helpers', () => {
  it('reads times from the text, null for what does not parse', () => {
    expect(parseParts([part('0:10', '0:20'), part('abc', '1:00')])).toEqual([{ start: 10, end: 20 }, null])
  })

  it('turns ranges back into text', () => {
    expect(partsFromRanges([{ start: 10, end: 20.5 }])).toHaveLength(1)
    expect(parseParts(partsFromRanges([{ start: 10, end: 20.5 }]))).toEqual([{ start: 10, end: 20.5 }])
  })

  it('names the problem of a cut', () => {
    expect(cutProblem([part('0:00', '0:10')], 60)).toBeNull()
    expect(cutProblem([part('x', '0:10')], 60)).toBe('range')
    expect(cutProblem([part('0:10', '0:05')], 60)).toBe('range')
    expect(cutProblem([part('0:00', '0:30'), part('0:20', '0:40')], 60)).toBe('order')
  })
})

describe('CutRangesEditor', () => {
  it('shows the parts and the kept length', () => {
    setup([part('0:00', '0:10'), part('0:20', '0:30')])
    expect(screen.getAllByRole('textbox')).toHaveLength(4)
    expect(screen.getByText(t('optimize.cutResult', { length: formatVideoTimeExact(20), parts: 2 }), { exact: false })).toBeTruthy()
  })

  it('reports an edited time', () => {
    const { onChange } = setup()
    fireEvent.change(screen.getAllByRole('textbox')[1], { target: { value: '0:15' } })
    expect(onChange).toHaveBeenCalledWith([part('0:00', '0:15')])
  })

  it('adds a part after the last one, and not when there is no room left', () => {
    const { onChange, unmount } = setup([part('0:00', '0:10')])
    fireEvent.click(screen.getByText(t('optimize.cutAddPart')))
    expect(onChange.mock.calls[0][0]).toHaveLength(2)
    expect(onChange.mock.calls[0][0][1].start).toBe(onChange.mock.calls[0][0][0].end)
    unmount()
    const full = setup([part('0:00', '0:59.9')])
    fireEvent.click(screen.getByText(t('optimize.cutAddPart')))
    expect(full.onChange).not.toHaveBeenCalled()
    expect(screen.getByTitle(t('optimize.cutNoRoom'))).toBeTruthy()
  })

  it('removes a part only when there is more than one', () => {
    const one = setup([part('0:00', '0:10')])
    expect(screen.queryByTitle(t('optimize.cutRemovePart'))).toBeNull()
    one.unmount()
    const { onChange } = setup([part('0:00', '0:10'), part('0:20', '0:30')])
    fireEvent.click(screen.getAllByTitle(t('optimize.cutRemovePart'))[0])
    expect(onChange).toHaveBeenCalledWith([part('0:20', '0:30')])
  })

  it('moves the start and the end with the sliders of the selected part', () => {
    const { onChange } = setup([part('0:00', '0:10'), part('0:20', '0:30')])
    fireEvent.click(screen.getAllByRole('textbox')[2])
    const [start, end] = screen.getAllByRole('slider') as HTMLInputElement[]
    fireEvent.change(start, { target: { value: '250' } })
    expect(onChange.mock.calls[0][0][1].start).toBe(formatVideoTimeExact(25))
    fireEvent.change(end, { target: { value: '5000' } })
    expect(onChange.mock.calls[1][0][1].end).toBe(formatVideoTimeExact(60))
  })

  it('explains the problem of a cut and hides the result line', () => {
    setup([part('0:00', '0:30'), part('0:20', '0:40')])
    expect(screen.getByText(t('optimize.errCutOrder'))).toBeTruthy()
    expect(screen.queryByText(t('optimize.cutResult', { length: formatVideoTimeExact(0), parts: 1 }), { exact: false })).toBeNull()
  })

  it('shows a range problem for text that is not a time', () => {
    setup([part('abc', '0:10')])
    expect(screen.getByText(t('optimize.errCut'))).toBeTruthy()
  })

  it('cannot preview without a playable file, and shows a video when it can', () => {
    const none = setup()
    expect(screen.getByText(t('optimize.cutPreviewUnsupported'))).toBeTruthy()
    expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(true)
    none.unmount()
    const { container } = setup([part('0:00', '0:10'), part('0:20', '0:30')], { previewUrl: 'wallpaper:///v.mp4' })
    fireEvent.click(screen.getByRole('switch'))
    expect(container.querySelector('video')?.getAttribute('src')).toBe('wallpaper:///v.mp4')
    expect(screen.getAllByTitle(t('optimize.cutSeam'))).toHaveLength(1)
  })

  it('shows an error when the preview cannot play', () => {
    const { container } = setup([part('0:00', '0:10')], { previewUrl: 'wallpaper:///v.mp4' })
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.error(container.querySelector('video')!)
    expect(screen.getAllByText(t('optimize.cutPreviewUnsupported'))).toHaveLength(1)
  })

  it('jumps the preview to the next kept part when it starts outside every part', () => {
    const { container } = setup([part('0:10', '0:20')], { previewUrl: 'wallpaper:///v.mp4' })
    fireEvent.click(screen.getByRole('switch'))
    const video = container.querySelector('video')!
    Object.defineProperty(video, 'currentTime', { value: 0, writable: true })
    fireEvent.play(video)
    expect(video.currentTime).toBe(10)
  })

  it('plays from just before the seam of a part', () => {
    const { container } = setup([part('0:00', '0:10'), part('0:20', '0:30')], { previewUrl: 'wallpaper:///v.mp4' })
    fireEvent.click(screen.getByRole('switch'))
    const video = container.querySelector('video') as HTMLVideoElement
    video.play = vi.fn<() => Promise<void>>(() => Promise.resolve())
    Object.defineProperty(video, 'currentTime', { value: 0, writable: true })
    fireEvent.click(screen.getByTitle(t('optimize.cutSeam')))
    expect(video.currentTime).toBe(8)
    expect(video.play).toHaveBeenCalled()
  })
})
