import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, Loader2, RotateCw } from 'lucide-react'
import type { ReleaseChoice, UpdateStatus, UpdateTarget } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { UPDATE_STATUS_KEY } from '../../hooks/queries'
import { currentLanguage, t } from '../../i18n'
import { pendingProgress, progressText } from './UpdateNotice'
import { useBusy } from '../../hooks/useBusy'
import { useEngineInstall } from '../../hooks/queries'

const NAMES: Record<UpdateTarget, string> = { app: 'WE Manager', engine: 'linux-wallpaperengine-kde' }

function canSwitch(target: UpdateTarget, status: UpdateStatus): boolean {
  return target === 'app'
    ? status.appInstall === 'appimage' || status.appInstall === 'deb'
    : status.engineInstall === 'prebuilt'
}

function isInstalledTag(tag: string, current: string | null | undefined): boolean {
  return !!current && (tag === current || tag === `v${current}`)
}

function versionLabel(r: ReleaseChoice, current: string | null | undefined): string {
  const date = new Date(r.publishedAt).toLocaleDateString(currentLanguage())
  const marks = [isInstalledTag(r.tag, current) ? t('update.versionInstalled') : '', r.prerelease ? t('update.versionPrerelease') : '']
  return [r.tag, ...marks.filter(Boolean)].join(' - ') + ` (${date})`
}

function defaultVersion(list: ReleaseChoice[], current: string | null | undefined): string {
  const others = list.filter((r) => !isInstalledTag(r.tag, current))
  return (others.find((r) => !r.prerelease) ?? others[0] ?? list[0])?.tag ?? ''
}

interface VersionChoicesProps {
  versions: ReleaseChoice[]
  selected: string
  current: string | null | undefined
  busy: boolean
  onSelect: (tag: string) => void
  onInstall: () => void
}

function VersionChoices({ versions, selected, current, busy, onSelect, onInstall }: VersionChoicesProps) {
  return (
    <>
      <select
        value={selected}
        onChange={(e) => { onSelect(e.target.value) }}
        disabled={busy}
        className="rounded-lg bg-fg/5 px-2 py-1.5 text-xs text-gray-300"
      >
        {versions.map((r) => (
          <option key={r.tag} value={r.tag}>{versionLabel(r, current)}</option>
        ))}
      </select>
      {!busy && (
        <button
          onClick={onInstall}
          className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500"
        >
          <Download size={12} />
          {t('update.installVersion')}
        </button>
      )}
    </>
  )
}

export default function VersionPicker({ target, status }: { target: UpdateTarget; status: UpdateStatus }) {
  const queryClient = useQueryClient()
  const [versions, setVersions] = useState<ReleaseChoice[] | null>(null)
  const [selected, setSelected] = useState('')
  const [loading, runLoad] = useBusy()
  const [error, setError] = useState<string | null>(null)
  const engine = useEngineInstall()

  if (!canSwitch(target, status)) return null

  // that of a pending update shows next to the update
  const appProgress = target === 'app' && !(status.app && pendingProgress(status)) ? status.appProgress : null
  const busy = target === 'app' ? status.appProgress?.stage === 'downloading' || status.appProgress?.stage === 'installing' : engine.busy
  const current = target === 'app' ? status.appVersion : status.engineVersion

  const load = () => runLoad(async () => {
    setError(null)
    try {
      const list = await window.electronAPI.updates.versions(target)
      setVersions(list)
      setSelected(defaultVersion(list, current))
    } catch (err) {
      setError(t('update.versionsFailed', { error: ipcMessage(err) }))
    }
  })

  async function install() {
    if (!selected) return
    if (!confirm(t('update.switchConfirm', { name: NAMES[target], version: selected }))) return
    if (target === 'app') {
      queryClient.setQueryData(UPDATE_STATUS_KEY, await window.electronAPI.updates.installApp(selected))
      return
    }
    await engine.install(selected)
  }

  return (
    <div className="mt-3">
      <p className="text-xs text-gray-400">{t('update.otherVersion', { name: NAMES[target] })}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {versions === null ? (
          <button
            onClick={() => void load()}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-fg/10 disabled:opacity-50"
          >
            {loading && <Loader2 size={12} className="animate-spin" />}
            {t('update.chooseVersion')}
          </button>
        ) : versions.length === 0 ? (
          <span className="text-xs text-gray-500">{t('update.noVersions')}</span>
        ) : (
          <VersionChoices versions={versions} selected={selected} current={current} busy={busy} onSelect={setSelected} onInstall={() => void install()} />
        )}
        {busy && <Loader2 size={12} className="animate-spin text-gray-400" />}
        {appProgress && (
          <span className={`text-xs ${appProgress.stage === 'error' ? 'text-red-400' : 'text-gray-400'}`}>{progressText(appProgress)}</span>
        )}
        {appProgress?.stage === 'ready' && (
          <button
            onClick={() => void window.electronAPI.updates.restart()}
            className="flex items-center gap-1.5 rounded-lg bg-accent-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-500"
          >
            <RotateCw size={12} />
            {t('update.restart')}
          </button>
        )}
        {target === 'engine' && engine.progress && (busy || engine.progress.stage === 'error') && (
          <span className={`text-xs ${engine.progress.stage === 'error' ? 'text-red-400' : 'text-gray-400'}`}>
            {engine.progress.message}
          </span>
        )}
      </div>
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  )
}
