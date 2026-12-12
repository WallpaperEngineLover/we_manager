// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { setShowAdvanced } from '../../hooks/useAdvancedSettings'
import Advanced, { AdvancedScope } from './Advanced'

const view = (inUse: boolean, scope?: string) => (
  <AdvancedScope.Provider value={scope}>
    <Advanced inUse={inUse}>
      <span>rare</span>
    </Advanced>
  </AdvancedScope.Provider>
)

const shown = () => screen.queryByText('rare') !== null

beforeEach(() => { setShowAdvanced(false) })

describe('Advanced', () => {
  it('follows the switch while the setting is at its default', () => {
    render(view(false))
    expect(shown()).toBe(false)
    act(() => { setShowAdvanced(true) })
    expect(shown()).toBe(true)
    act(() => { setShowAdvanced(false) })
    expect(shown()).toBe(false)
  })

  it('keeps a setting that was just put back to its default', () => {
    const { rerender } = render(view(true))
    rerender(view(false))
    expect(shown()).toBe(true)
  })

  it('hides it once the switch was turned on and off again', () => {
    const { rerender } = render(view(true))
    rerender(view(false))
    act(() => { setShowAdvanced(true) })
    act(() => { setShowAdvanced(false) })
    expect(shown()).toBe(false)
  })

  it('does not carry over to another wallpaper', () => {
    const { rerender } = render(view(true, 'first'))
    rerender(view(false, 'second'))
    expect(shown()).toBe(false)
    rerender(view(false, 'first'))
    expect(shown()).toBe(false)
  })
})
