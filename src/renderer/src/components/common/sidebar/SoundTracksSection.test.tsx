// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { WallpaperMeta } from '@shared/types'
import { installElectronApi } from '../../../test-utils/electronApi'
import { renderWithProviders } from '../../../test-utils/render'
import SoundTracksSection from './SoundTracksSection'
import type { SceneSectionProps } from './sidebarPersist'

describe('SoundTracksSection', () => {
  it('shows a track nobody changed as the default, not as muted, and can mute it', async () => {
    installElectronApi({ lwe: { listObjects: [{ id: '3', name: 'rain', type: 'sound' }, { id: '4', name: 'wind', type: 'sound' }] } })
    const persist = vi.fn<SceneSectionProps['persist']>(() => Promise.resolve())
    renderWithProviders(
      <SoundTracksSection id="1" meta={{ id: '1', soundVolume: { 4: 0 } } as unknown as WallpaperMeta} localPath="/w/1" stamp="s" lweInstalled live={false} persist={persist} preview={() => undefined} />
    )
    fireEvent.click(await screen.findByRole('button', { name: /Sound Tracks/ }))
    await screen.findByText('rain')
    expect(screen.getByText('Default')).toBeTruthy()
    expect(screen.getAllByText('muted')).toHaveLength(1)

    const [slider] = screen.getAllByRole('slider')
    fireEvent.pointerDown(slider)
    fireEvent.change(slider, { target: { value: '0' } })
    fireEvent.pointerUp(slider)
    await waitFor(() => { expect(persist).toHaveBeenCalledWith({ soundVolume: { 3: 0, 4: 0 } }) })
  })
})
