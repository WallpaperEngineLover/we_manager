export function emitter<T = void>(): { on: (cb: (value: T) => void) => () => void; emit: (value: T) => void } {
  const listeners = new Set<(value: T) => void>()
  return {
    on: (cb) => {
      listeners.add(cb)
      return () => { listeners.delete(cb) }
    },
    emit: (value) => {
      for (const cb of listeners) cb(value)
    }
  }
}
