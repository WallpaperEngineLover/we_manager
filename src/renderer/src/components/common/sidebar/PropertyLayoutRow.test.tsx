// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { LweProperty } from '@shared/types'
import { propertyLabelHtml } from '@shared/propertyLayout'
import { installElectronApi, type FakeElectronApi } from '../../../test-utils/electronApi'
import { PropertyLayoutRow } from './PropertyLayoutRow'

let fake: FakeElectronApi

beforeEach(() => {
  fake = installElectronApi()
})

const row = (type: LweProperty['type'], layout: LweProperty['layout']): LweProperty => ({ name: 'p', type, value: '', layout })

describe('PropertyLayoutRow', () => {
  it('draws Markdown labels as elements and opens links through the shell', () => {
    const html = propertyLabelHtml('**Bold** and [docs](https://example.com) <script>x</script>\nline two', true)
    const { container } = render(<PropertyLayoutRow property={row('text', { html, alertType: 'info' })} />)
    expect(container.querySelector('strong')?.textContent).toBe('Bold')
    expect(container.querySelector('script')).toBeNull()
    expect(container.textContent).toContain('<script>x</script>')
    expect(container.querySelector('br')).not.toBeNull()
    expect(container.firstElementChild?.className).toContain('border-sky-500/40')
    fireEvent.click(screen.getByText('docs'))
    expect(fake.api.shell.openExternal).toHaveBeenCalledWith('https://example.com/')
  })

  it('shows a divider without a label', () => {
    const { container, rerender } = render(<PropertyLayoutRow property={row('divider', { html: 'Section' })} />)
    expect(container.textContent).toBe('Section')
    rerender(<PropertyLayoutRow property={row('divider', {})} />)
    expect(container.textContent).toBe('')
    expect(container.querySelector('hr')).not.toBeNull()
  })

  it('shows an image from the wallpaper folder and opens its link', () => {
    const { container } = render(
      <PropertyLayoutRow property={row('image', { imagePath: '/w/assets/a.png', fit: true, url: 'https://e.com/' })} />
    )
    expect(container.querySelector('img')?.getAttribute('src')).toBe('wallpaper:///w/assets/a.png')
    fireEvent.click(container.querySelector('button')!)
    expect(fake.api.shell.openExternal).toHaveBeenCalledWith('https://e.com/')
  })

  it('finds an image whose name holds characters a URL gives a meaning', () => {
    const { container } = render(<PropertyLayoutRow property={row('image', { imagePath: '/w/assets/50% #2?.png' })} />)
    const src = container.querySelector('img')!.getAttribute('src')!
    expect(decodeURIComponent(new URL(src).href.replace('wallpaper://', ''))).toBe('/w/assets/50% #2?.png')
    expect(new URL(src).hash + new URL(src).search).toBe('')
  })

  it('draws a button with its label and nothing without layout data', () => {
    const { container, rerender } = render(<PropertyLayoutRow property={row('button', { html: 'Go', icon: 'fa-star' })} />)
    expect(container.textContent).toBe('Go')
    expect(container.querySelector('svg')).not.toBeNull()
    rerender(<PropertyLayoutRow property={{ name: 'p', type: 'text', value: '' }} />)
    expect(container.textContent).toBe('')
  })
})
