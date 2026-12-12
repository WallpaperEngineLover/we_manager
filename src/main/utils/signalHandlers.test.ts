import { describe, expect, it } from 'vitest'
import { catchesSignal } from './signalHandlers'

const ignore = (): void => {}

describe.skipIf(process.platform !== 'linux')('catchesSignal', () => {
  it('reads the handlers a process has installed', () => {
    expect(catchesSignal(process.pid, 'SIGUSR2')).toBe(false)
    process.on('SIGUSR2', ignore)
    try {
      expect(catchesSignal(process.pid, 'SIGUSR2')).toBe(true)
    } finally {
      process.off('SIGUSR2', ignore)
    }
  })

  it('does not hold anything back when it cannot tell', () => {
    expect(catchesSignal(91_000_000, 'SIGUSR1')).toBe(true)
  })
})
