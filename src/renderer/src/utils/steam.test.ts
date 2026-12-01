import { describe, expect, it } from 'vitest'
import { withIpcErrorCode } from '@shared/ipcError'
import { shouldRetrySteamQuery } from './steam'

const overIpc = (message: string): Error => new Error(`Error invoking remote method 'workshop:query': Error: ${withIpcErrorCode(new Error(message)).message}`)

describe('shouldRetrySteamQuery', () => {
  it('retries a first failure once', () => {
    expect(shouldRetrySteamQuery(0, overIpc('Steam timed out'))).toBe(true)
    expect(shouldRetrySteamQuery(1, overIpc('Steam timed out'))).toBe(false)
  })

  it('does not retry when Steam is limiting requests', () => {
    expect(shouldRetrySteamQuery(0, overIpc('HTTP 429'))).toBe(false)
    expect(shouldRetrySteamQuery(0, overIpc('Rate limit exceeded'))).toBe(false)
    expect(shouldRetrySteamQuery(0, overIpc('Too many requests'))).toBe(false)
  })

  it('does not mistake numbers containing 429 for rate limiting', () => {
    expect(shouldRetrySteamQuery(0, overIpc('item 1429855 could not be read'))).toBe(true)
  })
})
