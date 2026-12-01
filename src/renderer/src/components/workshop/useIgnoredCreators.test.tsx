// @vitest-environment jsdom
import { act, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { installElectronApi } from '../../test-utils/electronApi'
import { renderHookWithProviders } from '../../test-utils/render'
import { useIgnoredCreators } from './useIgnoredCreators'

describe('useIgnoredCreators', () => {
  it('ignores a creator that is not ignored and brings back one that is', async () => {
    const fake = installElectronApi({ config: { get: { ignoredCreators: ['7'] } } })
    const { result, client } = renderHookWithProviders(() => useIgnoredCreators())
    await waitFor(() => { expect(result.current.ignoredCreatorSet.has('7')).toBe(true) })
    await act(async () => { await result.current.toggleIgnoreCreator('7') })
    expect(fake.api.config.unignoreCreator).toHaveBeenCalledWith('7')
    await act(async () => { await result.current.toggleIgnoreCreator('8') })
    expect(fake.api.config.ignoreCreator).toHaveBeenCalledWith('8')
    expect(client.getQueryState(['ignored-creators'])?.isInvalidated === true || fake.api.config.get.mock.calls.length > 1).toBe(true)
  })
})
