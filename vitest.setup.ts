import { afterEach } from 'vitest'

// React components are only tested in files that ask for jsdom
if (typeof document !== 'undefined') {
  const { cleanup } = await import('@testing-library/react')
  afterEach(() => { cleanup() })
}
