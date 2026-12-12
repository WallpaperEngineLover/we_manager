import { createStore } from './externalStore'
import { readStored, writeStored } from '../utils/storage'

const STORAGE_KEY = 'showAdvancedSettings'

function load(): boolean {
  return readStored(STORAGE_KEY) === 'true'
}

const store = createStore({ show: load() })

export const useShowAdvanced = (): boolean => store.useSelect((state) => state.show)

export function setShowAdvanced(show: boolean): void {
  store.update({ show })
  writeStored(STORAGE_KEY, String(show))
}
