import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FolderPlus, HardDrive, X } from 'lucide-react'
import { ipcMessage } from '@shared/ipcError'
import type { ExtraLibrary } from '@shared/types'
import { invalidateScanned, useConfig } from '../../hooks/queries'
import { useBusy } from '../../hooks/useBusy'
import { t } from '../../i18n'
import DraftInput from '../common/DraftInput'
import { ToolbarButton } from '../common/GridControls'
import { SectionTitle } from './SettingsCard'

function folderName(p: string): string {
  return p.split('/').filter(Boolean).pop() ?? p
}

export default function LibraryFoldersSettings() {
  const queryClient = useQueryClient()
  const libraries = useConfig()?.extraLibraries ?? []
  const [scanning, runScan] = useBusy()
  const [status, setStatus] = useState<string | null>(null)

  async function save(next: ExtraLibrary[]) {
    await window.electronAPI.config.setExtraLibraries(next)
    await queryClient.invalidateQueries({ queryKey: ['config'] })
  }

  async function saveAndScan(next: ExtraLibrary[]) {
    setStatus(null)
    try {
      await save(next)
    } catch (err) {
      setStatus(ipcMessage(err))
      return
    }
    await runScan(async () => {
      try {
        const result = await window.electronAPI.library.scan()
        setStatus(t('folders.rescanned', { imported: result.imported, removed: result.removed }))
      } catch (err) {
        setStatus(t('folders.scanFailed', { error: ipcMessage(err) }))
      }
    })
    invalidateScanned(queryClient)
  }

  async function handleAdd() {
    const picked = await window.electronAPI.config.pickFolder(t('folders.pickTitle'))
    if (!picked || libraries.some((l) => l.path === picked)) return
    await saveAndScan([...libraries, { path: picked, name: folderName(picked) }])
  }

  async function handleRename(library: ExtraLibrary, text: string) {
    const name = text.trim()
    if (!name || name === library.name) return
    await save(libraries.map((l) => (l.path === library.path ? { ...l, name } : l)))
  }

  return (
    <div>
      <SectionTitle title={t('folders.title')} hint={t('folders.description')} />
      {libraries.length > 0 && (
        <ul className="mt-2 space-y-1">
          {libraries.map((l) => (
            <li key={l.path} className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200">
              <HardDrive size={14} className="shrink-0 text-gray-500" />
              <DraftInput
                type="text"
                saved={l.name}
                commit={(text) => void handleRename(l, text)}
                title={t('folders.name')}
                className="w-32 shrink-0 rounded bg-transparent px-1 text-gray-100 outline-none focus:bg-fg/5 focus:ring-1 focus:ring-accent-500"
              />
              <span className="flex-1 truncate text-xs text-gray-500" title={l.path}>
                {l.path}
              </span>
              <button
                onClick={() => void saveAndScan(libraries.filter((x) => x.path !== l.path))}
                disabled={scanning}
                title={t('folders.remove')}
                className="rounded p-0.5 text-gray-500 hover:bg-fg/10 hover:text-gray-200 disabled:opacity-50"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ToolbarButton onClick={() => void handleAdd()} busy={scanning} disabled={scanning} icon={<FolderPlus size={16} />} className="mt-3">
        {scanning ? t('folders.scanning') : t('folders.add')}
      </ToolbarButton>
      {status && <p className="mt-2 text-xs text-gray-500">{status}</p>}
    </div>
  )
}
