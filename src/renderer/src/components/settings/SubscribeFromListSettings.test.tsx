// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { installElectronApi, type FakeElectronApi } from '../../test-utils/electronApi'
import { renderWithProviders } from '../../test-utils/render'
import { t } from '../../i18n'
import SubscribeFromListSettings from './SubscribeFromListSettings'

let fake: FakeElectronApi

const box = () => screen.getByRole('textbox')
const startButton = () => screen.getByRole('button', { name: t('subscribeList.start') })

beforeEach(() => {
  fake = installElectronApi({ steam: { subscribe: { locked: false, installed: true } } })
})

describe('SubscribeFromListSettings', () => {
  it('cannot start without a valid id', () => {
    renderWithProviders(<SubscribeFromListSettings />)
    expect((startButton() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(box(), { target: { value: 'no ids here' } })
    expect((startButton() as HTMLButtonElement).disabled).toBe(true)
  })

  it('counts what it found and what it ignored', () => {
    renderWithProviders(<SubscribeFromListSettings />)
    fireEvent.change(box(), { target: { value: '1111111111\n2222222222\nhello\n1111111111' } })
    expect(screen.getByText(new RegExp(t('subscribeList.found', { found: 2 })))).toBeTruthy()
    expect((startButton() as HTMLButtonElement).disabled).toBe(false)
  })

  it('subscribes to every id once and shows the result', async () => {
    const { client } = renderWithProviders(<SubscribeFromListSettings />)
    client.setQueryData(['library'], [])
    fireEvent.change(box(), { target: { value: '1111111111, 2222222222\nhttps://steamcommunity.com/sharedfiles/filedetails/?id=3333333333' } })
    fireEvent.click(startButton())
    await waitFor(() => { expect(fake.api.steam.subscribe).toHaveBeenCalledTimes(3) })
    expect(fake.api.steam.subscribe.mock.calls.map((c) => c[0]).sort()).toEqual(['1111111111', '2222222222', '3333333333'])
    await waitFor(() => { expect(screen.getByText(t('subscribeList.progress', { subscribed: 3, total: 3, done: 3 }))).toBeTruthy() })
    await waitFor(() => { expect(client.getQueryState(['library'])?.isInvalidated).toBe(true) })
  })

  it('reports the ones that failed and lets the list be cleared', async () => {
    fake.api.steam.subscribe.mockImplementation(async (id: string) => {
      if (id === '2222222222') throw new Error('nope')
      return { locked: false, installed: true }
    })
    renderWithProviders(<SubscribeFromListSettings />)
    fireEvent.change(box(), { target: { value: '1111111111 2222222222' } })
    fireEvent.click(startButton())
    await waitFor(() => { expect(screen.getByText(new RegExp(t('subscribeList.failed', { failed: 1 })))).toBeTruthy() })
    fireEvent.click(screen.getByRole('button', { name: t('subscribeList.clear') }))
    expect((box() as HTMLTextAreaElement).value).toBe('')
    expect(screen.queryByText(new RegExp(t('subscribeList.failed', { failed: 1 })))).toBeNull()
  })

  it('does not subscribe again to what is already done when started a second time', async () => {
    renderWithProviders(<SubscribeFromListSettings />)
    fireEvent.change(box(), { target: { value: '1111111111' } })
    fireEvent.click(startButton())
    await waitFor(() => { expect(screen.getByText(t('subscribeList.progress', { subscribed: 1, total: 1, done: 1 }))).toBeTruthy() })
    fireEvent.change(box(), { target: { value: '1111111111 2222222222' } })
    await act(async () => { fireEvent.click(startButton()) })
    await waitFor(() => { expect(screen.getByText(t('subscribeList.progress', { subscribed: 2, total: 2, done: 2 }))).toBeTruthy() })
    expect(fake.api.steam.subscribe.mock.calls.map((c) => c[0])).toEqual(['1111111111', '2222222222'])
  })
})
