// @vitest-environment jsdom
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { PlaylistImportResult } from '@shared/playlistFile'
import { renderWithProviders } from '../../test-utils/render'
import PlaylistImportReport from './PlaylistImportReport'

const report: PlaylistImportResult = {
  kind: 'wallpaper-engine', imported: [], skipped: 0, already: 0, missingIds: ['1'], unmatched: 0, neverTitles: [], repeatTitles: []
}

describe('PlaylistImportReport', () => {
  it('does not claim a config had nothing when it brought folders', () => {
    renderWithProviders(<PlaylistImportReport report={{ ...report, folders: 2 }} onClose={() => undefined} />)
    expect(screen.queryByText('There are no playlists in this file.')).toBeNull()
    expect(screen.getByText('Import config.json')).toBeTruthy()
  })
})
