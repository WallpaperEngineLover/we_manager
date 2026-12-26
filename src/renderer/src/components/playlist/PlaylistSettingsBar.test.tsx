// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DayNightSettings } from '@shared/dayNight'
import type { Playlist, PlaylistSettings } from '@shared/types'
import { renderWithProviders } from '../../test-utils/render'
import PlaylistSettingsBar from './PlaylistSettingsBar'

function setup(dayNight: DayNightSettings) {
  const updateSettings = vi.fn<(patch: Partial<PlaylistSettings>) => Promise<void>>(async () => undefined)
  const playlist = { id: 'pl', title: 'Mix', settings: { defaultDurationSec: 60, defaultVolume: 50, dayNight }, items: [] } as unknown as Playlist
  renderWithProviders(<PlaylistSettingsBar playlist={playlist} mode="timer" favoriteCount={0} updateSettings={updateSettings} />)
  return updateSettings
}

function type(label: string, ...values: string[]): HTMLInputElement {
  const input = screen.getByLabelText<HTMLInputElement>(label)
  for (const value of values) {
    fireEvent.change(input, { target: { value } })
    expect(input.value).toBe(value)
  }
  return input
}

describe('day / night fields', () => {
  it('keeps the digits typed into a time and saves it once', () => {
    const dayNight: DayNightSettings = { source: 'times', sunrise: 420, sunset: 1140 }
    const updateSettings = setup(dayNight)
    const input = type('Night starts', '02:00', '22:00', '22:30')
    expect(updateSettings).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(updateSettings.mock.calls).toEqual([[{ dayNight: { ...dayNight, sunset: 1350 } }]])
  })

  it('takes a decimal latitude, limits it and clears it', () => {
    const dayNight: DayNightSettings = { source: 'location', sunrise: 420, sunset: 1140, latitude: 10, longitude: 13.4 }
    const updateSettings = setup(dayNight)
    fireEvent.blur(type('Latitude', '5', '52', '', '52.5'))
    expect(updateSettings).toHaveBeenLastCalledWith({ dayNight: { ...dayNight, latitude: 52.5 } })
    fireEvent.blur(type('Latitude', '525'))
    expect(updateSettings).toHaveBeenLastCalledWith({ dayNight: { ...dayNight, latitude: 90 } })
    fireEvent.blur(type('Latitude', ''))
    expect(updateSettings).toHaveBeenLastCalledWith({ dayNight: { ...dayNight, latitude: undefined } })
    fireEvent.blur(type('Latitude'))
    expect(updateSettings).toHaveBeenCalledTimes(3)
  })
})
