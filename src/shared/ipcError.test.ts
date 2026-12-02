import { describe, expect, it } from 'vitest'
import { CodedError, errorCodes, errorText, hasErrorCode, ipcMessage, withIpcErrorCode } from './ipcError'

const flattened = (err: Error): Error => new Error(`Error invoking remote method 'workshop:query': Error: ${err.message}`)

describe('withIpcErrorCode', () => {
  it('marks the messages of throttled Steam calls', () => {
    for (const text of ['HTTP 429', 'Rate limit exceeded', 'Too many requests']) {
      expect(errorCodes(flattened(withIpcErrorCode(new Error(text))))).toEqual(['throttled'])
    }
  })

  it('does not mistake numbers containing 429 for rate limiting', () => {
    expect(errorCodes(withIpcErrorCode(new Error('item 1429855 could not be read')))).toEqual([])
  })

  it('marks an unreachable Steam and keeps both codes when a message has both', () => {
    expect(errorCodes(withIpcErrorCode(new Error('Steam not running')))).toEqual(['steam-unavailable'])
    expect(errorCodes(withIpcErrorCode(new Error('Steam rate limit')))).toEqual(['throttled', 'steam-unavailable'])
  })

  it('takes the code of a typed error whatever its text says', () => {
    expect(errorCodes(withIpcErrorCode(new CodedError('throttled', 'slow down')))).toEqual(['throttled'])
  })

  it('leaves other errors and already marked ones alone', () => {
    const plain = new Error('disk full')
    expect(withIpcErrorCode(plain)).toBe(plain)
    const marked = withIpcErrorCode(new Error('Steam not running'))
    expect(withIpcErrorCode(marked)).toBe(marked)
  })
})

describe('error text', () => {
  it('strips the marker from what the user reads', () => {
    const err = flattened(withIpcErrorCode(new Error('Steam not running')))
    expect(errorText(err)).toBe("Error invoking remote method 'workshop:query': Error: Steam not running")
    expect(hasErrorCode(err, 'steam-unavailable')).toBe(true)
    expect(hasErrorCode(err, 'throttled')).toBe(false)
  })

  it('can drop the wrapping of a rejected handler', () => {
    expect(ipcMessage(flattened(new Error('Not a playlist file.')))).toBe('Not a playlist file.')
    expect(ipcMessage('boom')).toBe('boom')
  })

  it('reads plain errors and non-errors', () => {
    expect(errorCodes(new Error('x'))).toEqual([])
    expect(errorText('boom')).toBe('boom')
  })
})
