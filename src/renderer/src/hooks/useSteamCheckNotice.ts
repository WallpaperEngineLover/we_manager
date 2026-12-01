import type { MessageKey } from '@shared/i18n'
import { createStore } from './externalStore'

const store = createStore<{ message: MessageKey | null }>({ message: null })

export function showSteamCheckNotice(message: MessageKey) {
  store.update({ message })
}

export function dismissSteamCheckNotice() {
  store.update({ message: null })
}

export const useSteamCheckNotice = store.use
