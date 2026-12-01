import { app } from 'electron'
import Store, { type Options } from 'electron-store'
import * as fs from 'fs'
import * as path from 'path'

export interface ResetStore {
  file: string
  keptAs: string
}

const resetStores: ResetStore[] = []

export function setAsideUnreadable(file: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  let target = `${file}.corrupt-${stamp}`
  for (let n = 2; fs.existsSync(target); n++) target = `${file}.corrupt-${stamp}-${n}`
  fs.renameSync(file, target)
  return target
}

export function openStore<T extends Record<string, any>>(options?: Options<T>): Store<T> {
  try {
    return new Store<T>(options)
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err
    const file = path.join(app.getPath('userData'), `${options?.name ?? 'config'}.json`)
    const keptAs = setAsideUnreadable(file)
    console.error(`[Store] ${file} is not valid JSON, starting with defaults. The old file is kept as ${keptAs}`)
    resetStores.push({ file, keptAs })
    return new Store<T>(options)
  }
}

function openRegenerable<T extends Record<string, any>>(options: Options<T>): Store<T> {
  try {
    return new Store<T>(options)
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err
    const file = path.join(app.getPath('userData'), `${options.name ?? 'config'}.json`)
    console.warn(`[Store] ${file} is not valid JSON, starting empty. The old file is kept as ${setAsideUnreadable(file)}`)
    return new Store<T>(options)
  }
}

export interface CacheStore<T> {
  get<K extends keyof T>(key: K): T[K]
  set<K extends keyof T>(key: K, value: T[K]): void
}

export function openCacheStore<T extends Record<string, any>>(options: Options<T> & { defaults: T }): CacheStore<T> {
  const memory: T = { ...options.defaults }
  const unsaved = new Set<keyof T>()
  let store: Store<T> | null = null
  try {
    store = openRegenerable<T>(options)
  } catch (err) {
    console.warn(`[Store] ${options.name ?? 'config'} is unavailable, keeping it in memory only:`, err)
  }
  return {
    get: (key) => {
      try {
        if (store && !unsaved.has(key)) return store.get(key)
      } catch (err) {
        console.warn(`[Store] Reading ${options.name ?? 'config'} failed:`, err)
      }
      return memory[key]
    },
    set: (key, value) => {
      memory[key] = value
      try {
        store?.set(key, value)
        unsaved.delete(key)
      } catch (err) {
        unsaved.add(key)
        console.warn(`[Store] Saving ${options.name ?? 'config'} failed:`, err)
      }
    }
  }
}

export function takeResetStores(): ResetStore[] {
  return resetStores.splice(0)
}
