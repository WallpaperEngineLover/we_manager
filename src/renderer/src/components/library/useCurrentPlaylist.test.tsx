// @vitest-environment jsdom
import { fireEvent, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { useCurrentPlaylist } from './useCurrentPlaylist'

it('adds the selection with the plus key, not while zooming with Ctrl', async () => {
  const { api } = installElectronApi({
    playlist: { getAll: [{ id: 'pl', items: [] }], getState: [{ screen: '*', playlistId: 'pl', isPlaying: true }] }
  })
  const { result } = renderHookWithProviders(() => useCurrentPlaylist(new Set(['1', '2'])))
  await waitFor(() => { expect(result.current.currentPlaylistId).toBe('pl') })
  fireEvent.keyDown(window, { key: '+', ctrlKey: true })
  const dialog = document.body.appendChild(document.createElement('div'))
  dialog.setAttribute('role', 'dialog')
  fireEvent.keyDown(window, { key: '+' })
  dialog.remove()
  expect(api.playlist.addItems).not.toHaveBeenCalled()
  fireEvent.keyDown(window, { key: '+' })
  expect(api.playlist.addItems).toHaveBeenCalledWith('pl', ['1', '2'])
})
