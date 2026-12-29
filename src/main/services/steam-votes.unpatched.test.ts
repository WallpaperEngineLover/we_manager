import { describe, expect, it, vi } from 'vitest'

vi.mock('timers/promises', () => ({ setTimeout: () => Promise.resolve() }))
vi.mock('./steam-list-cache', () => ({
  SteamListCache: class {
    record() {}
    useAccount() {}
    has() { return false }
    list() { return [] }
    unverified() { return [] }
    onChange() {}
    onVerified() {}
    maybeSync() {}
    applyCheck() { return false }
  }
}))

vi.mock('./config.service', () => ({ getKeepVotes: () => false }))
vi.mock('./vote-check', () => ({ VoteChecks: class { add() {} } }))

const steamCall = vi.hoisted(() => vi.fn<(method: string, ...args: unknown[]) => Promise<unknown>>())
vi.mock('./steam.service', () => ({
  steamCall,
  workshopCall: vi.fn<() => Promise<unknown>>(),
  isSteamRunning: () => true,
  isSteamOnline: () => Promise.resolve(true),
  getLocalAccountId: () => Promise.resolve(1)
}))

const { voteOnItemAndConfirm, setFavorite } = await import('./steam-votes')

describe('without the patched steamworks bindings', () => {
  it('votes through the raw call', async () => {
    steamCall.mockImplementation((method) => Promise.resolve(method === 'hasMethod' ? false : 1n))
    await expect(voteOnItemAndConfirm(6n, false)).resolves.toBeUndefined()
    expect(steamCall).toHaveBeenCalledWith('voteRaw', 6n, false)
  })

  it('favorites through the raw call', async () => {
    await expect(setFavorite(7n, true)).resolves.toBeUndefined()
    expect(steamCall).toHaveBeenCalledWith('favoriteRaw', expect.anything(), 7n, true)
  })
})
