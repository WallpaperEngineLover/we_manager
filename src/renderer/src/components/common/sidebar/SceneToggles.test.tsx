// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { t } from '../../../i18n'
import SceneToggles from './SceneToggles'
import type { SceneSectionProps } from './sidebarPersist'

function props(meta: Partial<WallpaperMeta> | null, extra: Partial<SceneSectionProps> = {}): SceneSectionProps {
  return {
    id: '1',
    meta: meta ? ({ type: 'scene', ...meta } as WallpaperMeta) : null,
    localPath: '/lib/1', stamp: 's',
    lweInstalled: true,
    live: false,
    persist: vi.fn<SceneSectionProps['persist']>(() => Promise.resolve()),
    preview: vi.fn<SceneSectionProps['preview']>(),
    ...extra
  }
}

const row = (key: Parameters<typeof t>[0]) => screen.getByText(t(key)).closest('button') as HTMLButtonElement

describe('SceneToggles', () => {
  it.each([
    ['not a scene', { meta: { type: 'video' } }],
    ['no local files', { localPath: undefined }],
    ['no engine', { lweInstalled: false }]
  ])('shows nothing for %s', (_name, override) => {
    const base = props({})
    const { container } = render(<SceneToggles {...base} {...(override as object)} meta={'meta' in override ? ({ ...base.meta, ...(override as { meta: object }).meta } as WallpaperMeta) : base.meta} />)
    expect(container.textContent).toBe('')
  })

  it('saves the opposite of the current value for each switch', async () => {
    const p = props({ disableParallax: true, expandCanvas: false, repairAssets: false })
    render(<SceneToggles {...p} />)
    fireEvent.click(row('detail.disableParallax'))
    fireEvent.click(row('detail.showFullImage'))
    fireEvent.click(row('detail.repairAssets'))
    await waitFor(() => { expect(p.persist).toHaveBeenCalledTimes(3) })
    expect(p.persist).toHaveBeenCalledWith({ disableParallax: false })
    expect(p.persist).toHaveBeenCalledWith({ expandCanvas: true })
    expect(p.persist).toHaveBeenCalledWith({ repairAssets: true })
  })

  it('makes the two x-ray modes exclusive', async () => {
    const p = props({ xrayFullReveal: true })
    render(<SceneToggles {...p} />)
    fireEvent.click(row('detail.disableXray'))
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ xrayDisabled: true, xrayFullReveal: false }) })
    fireEvent.click(row('detail.fullXray'))
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ xrayFullReveal: false, xrayDisabled: false }) })
  })

  it('treats full reveal as off while x-ray is disabled', async () => {
    const p = props({ xrayFullReveal: true, xrayDisabled: true })
    render(<SceneToggles {...p} />)
    fireEvent.click(row('detail.fullXray'))
    await waitFor(() => { expect(p.persist).toHaveBeenCalledWith({ xrayFullReveal: true, xrayDisabled: false }) })
  })

  it('ignores a second click while its save runs', async () => {
    let finish!: () => void
    const p = props({}, { persist: vi.fn<SceneSectionProps['persist']>(() => new Promise<void>((r) => { finish = r })) })
    render(<SceneToggles {...p} />)
    fireEvent.click(row('detail.disableParallax'))
    await waitFor(() => { expect(row('detail.disableParallax').disabled).toBe(true) })
    fireEvent.click(row('detail.disableParallax'))
    expect(p.persist).toHaveBeenCalledTimes(1)
    finish()
    await waitFor(() => { expect(row('detail.disableParallax').disabled).toBe(false) })
  })

  it('marks the switches live when the wallpaper is running', () => {
    render(<SceneToggles {...props({}, { live: true })} />)
    expect(screen.getAllByText(t('image.live'))).toHaveLength(5)
  })
})
