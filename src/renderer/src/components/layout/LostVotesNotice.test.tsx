// @vitest-environment jsdom
import { act, fireEvent, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { useAppEvents } from '../../hooks/useAppEvents'
import { useVoteAction } from '../../hooks/useVotes'
import { t } from '../../i18n'
import LostVotesNotice from './LostVotesNotice'

function App() {
  useAppEvents()
  const { vote } = useVoteAction()
  return (
    <>
      <LostVotesNotice />
      <button onClick={() => void vote('1', true)}>again</button>
    </>
  )
}

it('collects lost votes until they are cast again or dismissed', async () => {
  const fake = installElectronApi({ steam: { vote: { ok: true } } })
  renderWithProviders(<App />)
  expect(screen.queryByRole('status')).toBeNull()
  act(() => { fake.emit('votesLost', { ids: ['1', '2'], kept: false }) })
  act(() => { fake.emit('votesLost', { ids: ['2', '3'], kept: false }) })
  expect(screen.getByText(t('vote.lost', { count: 3 }))).toBeTruthy()
  fireEvent.click(screen.getByText('again'))
  await screen.findByText(t('vote.lost', { count: 2 }))
  fireEvent.click(screen.getByTitle(t('update.dismiss')))
  expect(screen.queryByRole('status')).toBeNull()
  act(() => { fake.emit('votesLost', { ids: ['4'], kept: true }) })
  expect(screen.getByText(t('vote.lostKept', { count: 1 }))).toBeTruthy()
  act(() => { fake.emit('votesLost', { ids: ['5', '6'], kept: false }) })
  expect(screen.getByText(t('vote.lostKept', { count: 1 }))).toBeTruthy()
  expect(screen.getByText(t('vote.lost', { count: 2 }))).toBeTruthy()
})
