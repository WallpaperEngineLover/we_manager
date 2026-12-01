// @vitest-environment jsdom
import { act, createEvent, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Reorderable, ReorderableSections, useReorder } from './Reorderable'

beforeEach(() => { localStorage.clear() })

describe('useReorder', () => {
  it('keeps the saved order, drops what is gone and adds what is new at the end', () => {
    localStorage.setItem('k', JSON.stringify(['c', 'gone', 'a']))
    const { result } = renderHook(() => useReorder('k', ['a', 'b', 'c']))
    expect(result.current.order).toEqual(['c', 'a', 'b'])
  })

  it('ignores a stored value that is not a list of ids', () => {
    localStorage.setItem('k', JSON.stringify({ x: 1 }))
    const { result } = renderHook(() => useReorder('k', ['a', 'b']))
    expect(result.current.order).toEqual(['a', 'b'])
  })

  it('moves an item before or after another and remembers it', () => {
    const { result } = renderHook(() => useReorder('k', ['a', 'b', 'c']))
    act(() => { result.current.move('a', 'c', true) })
    expect(result.current.order).toEqual(['b', 'c', 'a'])
    act(() => { result.current.move('a', 'b', false) })
    expect(result.current.order).toEqual(['a', 'b', 'c'])
    act(() => { result.current.move('a', 'a', true) })
    expect(result.current.order).toEqual(['a', 'b', 'c'])
    expect(JSON.parse(localStorage.getItem('k')!)).toEqual(['a', 'b', 'c'])
  })

  it('keeps the place of ids that are not shown right now', () => {
    localStorage.setItem('k', JSON.stringify(['a', 'hidden', 'b', 'c']))
    const { result, rerender } = renderHook(({ ids }) => useReorder('k', ids), { initialProps: { ids: ['a', 'b', 'c'] } })
    act(() => { result.current.move('c', 'a', false) })
    rerender({ ids: ['a', 'b', 'c', 'hidden'] })
    expect(result.current.order).toEqual(['c', 'hidden', 'a', 'b'])
  })

  it('sorts items by the order and leaves out unknown ones', () => {
    localStorage.setItem('k', JSON.stringify(['b', 'a']))
    const { result } = renderHook(() => useReorder('k', ['a', 'b']))
    expect(result.current.sortItems([{ id: 'a' }, { id: 'b' }, { id: 'zz' }], (i) => i.id)).toEqual([{ id: 'b' }, { id: 'a' }])
  })
})

function dataTransfer() {
  const data = new Map<string, string>()
  return { setData: (k: string, v: string) => data.set(k, v), effectAllowed: '' }
}

function dragOver(el: HTMLElement, clientY: number) {
  const event = createEvent.dragOver(el)
  Object.defineProperty(event, 'clientY', { value: clientY })
  fireEvent(el, event)
}

function dragStart(el: HTMLElement) {
  const event = createEvent.dragStart(el)
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer() })
  fireEvent(el, event)
}

describe('Reorderable', () => {
  function Pair({ onMove }: { onMove: (from: string, to: string, after: boolean) => void }) {
    return (
      <>
        <Reorderable group="g" id="a" onMove={onMove}><span>first</span></Reorderable>
        <Reorderable group="g" id="b" onMove={onMove}><span>second</span></Reorderable>
        <Reorderable group="other" id="c" onMove={onMove}><span>third</span></Reorderable>
      </>
    )
  }

  const box = (text: string) => screen.getByText(text).parentElement as HTMLElement

  it('moves an item dropped on another one, to the side the pointer is on', () => {
    const onMove = vi.fn<(from: string, to: string, after: boolean) => void>()
    render(<Pair onMove={onMove} />)
    const target = box('second')
    target.getBoundingClientRect = () => ({ top: 0, height: 100, left: 0, width: 100 }) as DOMRect
    dragStart(box('first'))
    dragOver(target, 80)
    fireEvent.drop(target)
    expect(onMove).toHaveBeenCalledWith('a', 'b', true)
    dragStart(box('first'))
    dragOver(target, 10)
    fireEvent.drop(target)
    expect(onMove).toHaveBeenLastCalledWith('a', 'b', false)
  })

  it('does not accept an item of another group or itself', () => {
    const onMove = vi.fn<(from: string, to: string, after: boolean) => void>()
    render(<Pair onMove={onMove} />)
    dragStart(box('third'))
    fireEvent.dragOver(box('first'))
    fireEvent.drop(box('first'))
    dragStart(box('first'))
    fireEvent.dragOver(box('first'))
    fireEvent.drop(box('first'))
    expect(onMove).not.toHaveBeenCalled()
    fireEvent.dragEnd(box('first'))
  })

  it('only starts a drag from the handle when it has one, and not when disabled', () => {
    const { rerender } = render(<Reorderable group="g" id="a" onMove={() => undefined} handle><span>item</span></Reorderable>)
    expect(box('item').getAttribute('draggable')).toBe('false')
    fireEvent.mouseDown(screen.getByTitle(/./))
    expect(box('item').getAttribute('draggable')).toBe('true')
    fireEvent.mouseUp(window)
    expect(box('item').getAttribute('draggable')).toBe('false')
    rerender(<Reorderable group="g" id="a" onMove={() => undefined} disabled><span>item</span></Reorderable>)
    expect(box('item').getAttribute('draggable')).toBe('false')
  })
})

describe('ReorderableSections', () => {
  it('shows the sections in the saved order and skips empty ones', () => {
    localStorage.setItem('sections', JSON.stringify(['two', 'one']))
    render(<ReorderableSections storageKey="sections" sections={[{ id: 'one', node: <p>One</p> }, { id: 'two', node: <p>Two</p> }, { id: 'none', node: null }]} />)
    const texts = screen.getAllByText(/One|Two/).map((el) => el.textContent)
    expect(texts).toEqual(['Two', 'One'])
  })
})
