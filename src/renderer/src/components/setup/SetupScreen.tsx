import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Upload, FilePlus, Loader2, ArrowRight } from 'lucide-react'
import { t, tn } from '../../i18n'
import LanguageSelect from '../settings/LanguageSelect'
import { FolderInput } from '../settings/SavedFields'
import UpdateCheckChoices from '../updates/UpdateCheckChoices'
import ConfigImportReport from '../playlist/ConfigImportReport'
import InstallFolderWarning from '../common/InstallFolderWarning'
import { useBusy } from '../../hooks/useBusy'
import { useWeConfigImport } from '../../hooks/useWeConfigImport'
import { UPDATE_STATUS_KEY, useUpdateStatus } from '../../hooks/queries'
import { ipcMessage } from '@shared/ipcError'

interface SetupScreenProps {
  defaultPath: string
  onComplete: () => void
}

export default function SetupScreen({ defaultPath, onComplete }: SetupScreenProps) {
  const [step, setStep] = useState<1 | 2>(1)
  const [selectedPath, setSelectedPath] = useState(defaultPath)
  const [pathError, setPathError] = useState<string | null>(null)
  const [saving, runSaving] = useBusy()
  const [importing, runImport] = useBusy()
  const [importResult, setImportResult] = useState<string | null>(null)
  const [updateChecks, setUpdateChecks] = useState({ app: true, engine: true })
  const updateStatus = useUpdateStatus()
  const showEngineCheck = updateStatus?.engineInstall !== 'bundled'
  const queryClient = useQueryClient()
  const weImport = useWeConfigImport()

  function changePath(path: string) {
    setPathError(null)
    setSelectedPath(path)
  }

  async function handleBrowse() {
    const picked = await window.electronAPI.config.pickFolder()
    if (picked) changePath(picked)
  }

  async function handleConfirmPath() {
    await runSaving(async () => {
      setPathError(null)
      try {
        await window.electronAPI.config.setWorkshopPath(selectedPath)
        setStep(2)
      } catch (err) {
        setPathError(ipcMessage(err))
      }
    })
  }

  const handleImportConfig = () => runImport(async () => {
    setImportResult(null)
    try {
      const result = await weImport.pickAndImport()
      if (result) setImportResult(t('setup.imported', { folders: result.folders, playlists: result.playlists }))
    } catch (err) {
      setImportResult(t('setup.importFailed', { error: ipcMessage(err) }))
    }
  })

  const handleCreateFresh = () => runImport(async () => {
    try {
      await window.electronAPI.config.createFresh()
      setImportResult(t('setup.created'))
    } catch (err) {
      setImportResult(t('setup.failed', { error: ipcMessage(err) }))
    }
  })

  async function handleFinish() {
    const status = await window.electronAPI.updates.setChecks({
      app: updateChecks.app,
      engine: showEngineCheck && updateChecks.engine
    })
    queryClient.setQueryData(UPDATE_STATUS_KEY, status)
    onComplete()
  }

  const platformHint =
    navigator.userAgent.includes('Win')
      ? 'C:\\Program Files (x86)\\Steam\\steamapps\\workshop\\content\\431960'
      : '~/.steam/steam/steamapps/workshop/content/431960'

  return (
    <div className="flex h-full items-center justify-center bg-app">
      <div className="w-full max-w-lg rounded-xl border border-fg/10 bg-card p-8">
        <div className="flex items-start justify-between gap-4">
          <h1 className="text-xl font-semibold text-gray-100">{t('setup.welcome')}</h1>
          <LanguageSelect />
        </div>

        <div className="mt-4 flex items-center gap-2 text-xs text-gray-600">
          <span className={step === 1 ? 'text-accent-400' : 'text-gray-500'}>
            {t('setup.step1')}
          </span>
          <ArrowRight size={10} />
          <span className={step === 2 ? 'text-accent-400' : 'text-gray-500'}>
            {t('setup.step2')}
          </span>
        </div>

        {step === 1 && (
          <>
            <p className="mt-4 text-sm text-gray-400">
              {t('setup.selectFolder')}
            </p>

            <div className="mt-6">
              <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
                {t('setup.workshopFolder')}
              </label>
              <FolderInput value={selectedPath} onChange={changePath} onBrowse={() => void handleBrowse()} />
              <InstallFolderWarning folder={selectedPath} onUse={changePath} />
              {pathError && <p className="mt-2 text-xs text-red-400">{pathError}</p>}
              <p className="mt-1 text-xs text-gray-600">
                {tn('setup.typically', { path: <span className="font-mono">{platformHint}</span> })}
              </p>
            </div>

            <button
              onClick={() => void handleConfirmPath()}
              disabled={!selectedPath || saving}
              className="mt-8 flex w-full items-center justify-center gap-2 rounded-lg bg-accent-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <ArrowRight size={16} />
              )}
              {t('common.next')}
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <p className="mt-4 text-sm text-gray-400">
              {tn('setup.importQuestion', { file: <span className="font-mono text-gray-300">config.json</span> })}
            </p>

            <div className="mt-6 flex flex-col gap-3">
              <button
                onClick={() => void handleImportConfig()}
                disabled={importing}
                className="flex items-center gap-3 rounded-lg border border-fg/10 px-4 py-3 text-left transition-colors hover:bg-fg/5 disabled:opacity-50"
              >
                {importing ? (
                  <Loader2 size={20} className="animate-spin text-accent-400" />
                ) : (
                  <Upload size={20} className="text-accent-400" />
                )}
                <div>
                  <p className="text-sm font-medium text-gray-200">
                    {t('setup.importExisting')}
                  </p>
                  <p className="text-xs text-gray-500">
                    {t('setup.importExistingHint')}
                  </p>
                </div>
              </button>

              <button
                onClick={() => void handleCreateFresh()}
                disabled={importing}
                className="flex items-center gap-3 rounded-lg border border-fg/10 px-4 py-3 text-left transition-colors hover:bg-fg/5 disabled:opacity-50"
              >
                <FilePlus size={20} className="text-gray-400" />
                <div>
                  <p className="text-sm font-medium text-gray-200">{t('setup.fresh')}</p>
                  <p className="text-xs text-gray-500">
                    {t('setup.freshHint')}
                  </p>
                </div>
              </button>
            </div>

            {importResult && (
              <div className="mt-4 rounded-lg bg-fg/5 px-4 py-3 text-xs text-gray-300">
                {importResult}
              </div>
            )}

            <div className="mt-6 rounded-lg border border-fg/10 px-4 py-3">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">{t('update.title')}</p>
              <UpdateCheckChoices value={updateChecks} onChange={setUpdateChecks} showEngine={showEngineCheck} />
            </div>

            <button
              onClick={() => void handleFinish()}
              disabled={importing}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-accent-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-500 disabled:opacity-50"
            >
              <Check size={16} />
              {importResult ? t('common.done') : t('setup.skip')}
            </button>
          </>
        )}
      </div>
      <ConfigImportReport />
    </div>
  )
}
