// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useSelectableGrid } from './useSelectableGrid'

const IDS = ['a', 'b', 'c', 'd']

function Grid({ onOpen }: { onOpen?: (id: string) => void }) {
  const grid = useSelectableGrid({ ids: IDS, dataAttr: 'data-card', onOpenDetail: onOpen })
  return (
    <div>
      <div data-testid="grid" {...grid.containerProps}>
        {IDS.map((id) => (
          <div key={id} data-card={id} data-testid={id} onClick={(e) => { grid.handleCardSelect(id, e) }} />
        ))}
        <button>next page</button>
      </div>
      <output data-testid="selected">{[...grid.selectedIds].sort().join(',')}</output>
      <button onClick={() => { grid.clearSelection() }}>clear</button>
      <button onClick={() => { screen.getByTestId('menu').textContent = grid.selectForContextMenu('c').join(',') }}>menu</button>
      <output data-testid="menu" />
      <output data-testid="marquee">{grid.marquee.use().drawn ? 'drawing' : ''}</output>
    </div>
  )
}

const selected = () => screen.getByTestId('selected').textContent

describe('useSelectableGrid', () => {
  it('opens the detail of a plain click and selects only that card', () => {
    const open = vi.fn<(id: string) => void>()
    render(<Grid onOpen={open} />)
    fireEvent.click(screen.getByTestId('b'))
    expect(selected()).toBe('b')
    expect(open).toHaveBeenCalledWith('b', expect.anything())
    fireEvent.click(screen.getByTestId('c'))
    expect(selected()).toBe('c')
  })

  it('toggles with ctrl and extends a range with shift', () => {
    render(<Grid />)
    fireEvent.click(screen.getByTestId('a'))
    fireEvent.click(screen.getByTestId('c'), { ctrlKey: true })
    expect(selected()).toBe('a,c')
    fireEvent.click(screen.getByTestId('a'), { ctrlKey: true })
    expect(selected()).toBe('c')
    fireEvent.click(screen.getByTestId('d'), { ctrlKey: true })
    fireEvent.click(screen.getByTestId('a'), { shiftKey: true })
    expect(selected()).toBe('a,b,c,d')
  })

  it('clears with Escape and selects all with ctrl+A, except while typing', () => {
    render(<Grid />)
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true })
    expect(selected()).toBe('a,b,c,d')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(selected()).toBe('')
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true })
    expect(selected()).toBe('')
    input.remove()
  })

  it('leaves the keys to an open dialog', () => {
    render(<><Grid /><div role="dialog" /></>)
    fireEvent.click(screen.getByTestId('b'))
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(window, { key: 'a', ctrlKey: true })
    expect(selected()).toBe('b')
  })

  it('keeps the selection when a button in the grid or its scrollbar is pressed', () => {
    render(<Grid />)
    fireEvent.click(screen.getByTestId('b'))
    fireEvent.mouseDown(screen.getByText('next page'), { button: 0 })
    expect(selected()).toBe('b')
    const grid = screen.getByTestId('grid')
    Object.defineProperties(grid, { offsetWidth: { value: 400 }, clientWidth: { value: 392 } })
    grid.getBoundingClientRect = () => new DOMRect(0, 0, 400, 100)
    fireEvent.mouseDown(grid, { button: 0, clientX: 395 })
    expect(selected()).toBe('b')
    fireEvent.mouseDown(grid, { button: 0, clientX: 300 })
    expect(selected()).toBe('')
  })

  it('keeps the selection for a right click inside it and replaces it outside', () => {
    render(<Grid />)
    fireEvent.click(screen.getByTestId('a'))
    fireEvent.click(screen.getByTestId('c'), { ctrlKey: true })
    fireEvent.click(screen.getByText('menu'))
    expect(screen.getByTestId('menu').textContent).toBe('a,c')
    fireEvent.click(screen.getByText('clear'))
    fireEvent.click(screen.getByTestId('a'))
    fireEvent.click(screen.getByText('menu'))
    expect(screen.getByTestId('menu').textContent).toBe('c')
    expect(selected()).toBe('c')
  })

  describe('dragging a box', () => {
    function layout() {
      const grid = screen.getByTestId('grid')
      grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 100, right: 400, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
      IDS.forEach((id, i) => {
        screen.getByTestId(id).getBoundingClientRect = () => ({ left: i * 100, top: 0, width: 90, height: 90, right: i * 100 + 90, bottom: 90, x: i * 100, y: 0, toJSON: () => ({}) })
      })
    }

    it('selects the cards the box touches', () => {
      render(<Grid />)
      layout()
      const grid = screen.getByTestId('grid')
      fireEvent.mouseDown(grid, { button: 0, clientX: 95, clientY: 95 })
      fireEvent.mouseMove(grid, { clientX: 150, clientY: 5 })
      expect(screen.getByTestId('marquee').textContent).toBe('drawing')
      fireEvent.mouseMove(grid, { clientX: 250, clientY: 5 })
      fireEvent.mouseUp(grid)
      expect(selected()).toBe('b,c')
      expect(screen.getByTestId('marquee').textContent).toBe('')
    })

    it('adds to the selection with ctrl and treats a tiny drag as a click', () => {
      render(<Grid />)
      layout()
      const grid = screen.getByTestId('grid')
      fireEvent.click(screen.getByTestId('a'))
      fireEvent.mouseDown(grid, { button: 0, clientX: 195, clientY: 95, ctrlKey: true })
      fireEvent.mouseMove(grid, { clientX: 230, clientY: 5 })
      fireEvent.mouseUp(grid)
      expect(selected()).toBe('a,c')
      fireEvent.mouseDown(grid, { button: 0, clientX: 395, clientY: 95 })
      fireEvent.mouseUp(grid)
      expect(selected()).toBe('')
    })

    it('does not start on a card or with another mouse button', () => {
      render(<Grid />)
      layout()
      fireEvent.mouseDown(screen.getByTestId('a'), { button: 0, clientX: 5, clientY: 5 })
      fireEvent.mouseMove(screen.getByTestId('grid'), { clientX: 300, clientY: 5 })
      expect(screen.getByTestId('marquee').textContent).toBe('')
      fireEvent.mouseDown(screen.getByTestId('grid'), { button: 2, clientX: 95, clientY: 95 })
      expect(screen.getByTestId('marquee').textContent).toBe('')
    })
  })
})
