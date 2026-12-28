// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import SetupScreen from './SetupScreen'

const report = { kind: 'wallpaper-engine', imported: [{ id: 'a', title: 'Evenings', count: 2 }], skipped: 0, already: 0, missingIds: ['5'], unmatched: 0, neverTitles: [], repeatTitles: [] }

it('takes the error away with the folder it was about', async () => {
  const fake = installElectronApi()
  fake.api.config.setWorkshopPath.mockRejectedValueOnce(new Error('not an absolute path'))
  renderWithProviders(<SetupScreen defaultPath="Steam" onComplete={vi.fn<() => void>()} />)
  fireEvent.click(screen.getByText('Next'))
  await screen.findByText('not an absolute path')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '/home/me/431960' } })
  expect(screen.queryByText('not an absolute path')).toBeNull()
})

describe('first launch config import', () => {
  it('imports the config and shows what was left out', async () => {
    const fake = installElectronApi({
      config: { pickFile: '/c.json', importWE: { folders: 1, playlists: 1, report, appRules: { imported: 0, skipped: 0 } } }
    })
    renderWithProviders(<SetupScreen defaultPath="/w" onComplete={vi.fn<() => void>()} />)
    fireEvent.click(screen.getByText('Next'))
    fireEvent.click(await screen.findByText(/Import existing/i))
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Evenings')).toBeTruthy()
    expect(screen.getByText('Copy missing IDs')).toBeTruthy()
    expect(fake.api.config.importWE).toHaveBeenCalledWith('/c.json')
  })
})
