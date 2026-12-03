import { leftSomethingOut, type PlaylistImportResult } from '@shared/playlistFile'
import { createStore } from './externalStore'
import { useInvalidateAfterConfigImport } from './queries'

const store = createStore<{ importing: boolean; report: PlaylistImportResult | null }>({ importing: false, report: null })

export const closeConfigImportReport = () => { store.update({ report: null }) }

export const useConfigImportReport = () => store.useSelect((s) => s.report)

export function useWeConfigImport() {
  const invalidate = useInvalidateAfterConfigImport()
  const importing = store.useSelect((s) => s.importing)

  async function pickAndImport() {
    const filePath = await window.electronAPI.config.pickFile()
    if (!filePath) return null
    store.update({ importing: true })
    try {
      const result = await window.electronAPI.config.importWE(filePath)
      if (leftSomethingOut(result.report)) store.update({ report: result.report })
      return result
    } finally {
      invalidate()
      store.update({ importing: false })
    }
  }

  return { importing, pickAndImport }
}
