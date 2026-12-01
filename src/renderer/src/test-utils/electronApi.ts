import { vi } from 'vitest'

type Spy = ReturnType<typeof vi.fn>
type Groups = Record<string, Record<string, Spy>>

// every window.electronAPI.<group>.<call> is a spy that resolves with the given answer (undefined by default);
// on.<event> returns an unsubscribe function and remembers the listener, emit() calls the listeners
export interface FakeElectronApi {
  api: Groups
  emit: (event: string, payload?: unknown) => void
}

export function installElectronApi(answers: Record<string, Record<string, unknown>> = {}): FakeElectronApi {
  const groups: Groups = {}
  const listeners = new Map<string, Set<(payload: unknown) => void>>()

  function spyFor(group: string, call: string): Spy {
    groups[group] ??= {}
    if (!groups[group][call]) {
      if (group === 'on') {
        groups.on[call] = vi.fn<(cb: (payload: unknown) => void) => () => void>((cb) => {
          if (!listeners.has(call)) listeners.set(call, new Set())
          listeners.get(call)!.add(cb)
          return () => { listeners.get(call)?.delete(cb) }
        })
      } else {
        const answer = answers[group]?.[call]
        groups[group][call] = vi.fn<(...args: unknown[]) => Promise<unknown>>(async (...args) => (typeof answer === 'function' ? (answer as (...a: unknown[]) => unknown)(...args) : answer))
      }
    }
    return groups[group][call]
  }

  const groupProxy = (name: string) => new Proxy({} as Record<string, Spy>, { get: (_t, call: string) => spyFor(name, call) })
  const api = new Proxy({} as Groups, { get: (_t, name: string) => groupProxy(name) })
  ;(window as unknown as { electronAPI: unknown }).electronAPI = api
  return {
    api,
    emit: (event, payload) => { for (const cb of Array.from(listeners.get(event) ?? [])) cb(payload) }
  }
}
