import { useEffect, useState } from 'react'
import { Loader2, Lock, Pause, Play, Radar, RefreshCw, SkipBack, SkipForward } from 'lucide-react'
import { LAN_DEFAULT_PORT, LAN_NAME_MAX, LAN_SYNC_ROLES, LAN_MIN_PORT, isPort, type LanCommand, type LanServerInfo, type LanSyncSettings as Settings, type LanSyncStatus } from '@shared/lanSync'
import { ipcMessage } from '@shared/ipcError'
import { inputClass } from '../common/inputClass'
import Advanced from '../common/Advanced'
import ToggleRow from '../common/ToggleRow'
import SettingsCard from './SettingsCard'
import { t } from '../../i18n'
import { blurOnEnter } from '../../utils/dom'
import { usePlaybackStates } from '../../hooks/queries'
import { useBusy } from '../../hooks/useBusy'
import { useToast } from '../common/Toast'

const ERROR_KEYS = {
  timeout: 'lanSync.err.timeout',
  noServer: 'lanSync.err.noServer',
  secret: 'lanSync.err.secret',
  protocol: 'lanSync.err.protocol',
  closed: 'lanSync.err.closed',
  invalidPort: 'lanSync.err.invalidPort'
} as const

function lanErrorText(error: string): string {
  return error in ERROR_KEYS ? t(ERROR_KEYS[error as keyof typeof ERROR_KEYS]) : error
}

function statusText(status: LanSyncStatus): string | null {
  if (status.state === 'serving') return t('lanSync.serving', { count: status.clients })
  if (status.state === 'connected') return t('lanSync.connectedTo', { server: status.server ?? '' })
  if (status.state === 'connecting') return t('lanSync.connecting', { server: status.server ?? '' })
  if (status.state === 'error') return lanErrorText(status.error ?? 'closed')
  return null
}

function ServerRow({ server, selected, onPick }: { server: LanServerInfo; selected: boolean; onPick: () => void }) {
  return (
    <button
      onClick={onPick}
      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${
        selected ? 'bg-accent-500/20 text-fg' : 'bg-fg/5 text-gray-300 hover:bg-fg/10'
      }`}
    >
      <span className="flex-1 truncate">{t('lanSync.serverRow', { name: server.name, address: server.address, port: server.port })}</span>
      {server.needsSecret && <Lock size={13} className="shrink-0 text-gray-500" aria-label={t('lanSync.needsSecret')} />}
    </button>
  )
}

const controlClass = 'flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/10'

const send = (command: LanCommand) => void window.electronAPI.lanSync.command(command)

function PlaybackControls({ status: { state, controlsServer, serverPlayback, ...own } }: { status: LanSyncStatus }) {
  const ownPlaying = usePlaybackStates().some((s) => s.isPlaying)
  const playing = serverPlayback?.isPlaying ?? ownPlaying
  const wallpapersPaused = serverPlayback?.wallpapersPaused ?? own.wallpapersPaused

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <button onClick={() => send('previous')} title={t('playlist.previous')} aria-label={t('playlist.previous')} className={controlClass}>
          <SkipBack size={14} />
        </button>
        <button onClick={() => send(playing ? 'pause' : 'resume')} className={controlClass}>
          {playing ? <Pause size={14} /> : <Play size={14} />}
          {t(playing ? 'lanSync.pausePlaylist' : 'lanSync.resumePlaylist')}
        </button>
        <button onClick={() => send('next')} title={t('common.next')} aria-label={t('common.next')} className={controlClass}>
          <SkipForward size={14} />
        </button>
        <button onClick={() => send(wallpapersPaused ? 'resumeWallpapers' : 'pauseWallpapers')} className={controlClass}>
          {wallpapersPaused ? <Play size={14} /> : <Pause size={14} />}
          {t(wallpapersPaused ? 'lanSync.resumeWallpapers' : 'lanSync.pauseWallpapers')}
        </button>
      </div>
      {state === 'connected' && (
        <p className="text-xs text-gray-500">{t(controlsServer ? 'lanSync.controlHint' : 'lanSync.controlRefused')}</p>
      )}
    </div>
  )
}

type Save = (patch: Partial<Settings>) => Promise<void>

function IdentityFields({ settings, save }: { settings: Settings; save: Save }) {
  return (
    <div className="mt-3 grid max-w-md grid-cols-2 gap-3 text-sm">
      <label className="flex flex-col gap-1 text-xs text-gray-500">
        {t('lanSync.port')}
        <input
          type="number"
          min={LAN_MIN_PORT}
          max={65535}
          defaultValue={settings.port}
          onKeyDown={blurOnEnter}
          onBlur={(e) => {
            const port = Number(e.target.value)
            if (port !== settings.port && isPort(port)) void save({ port })
            else e.target.value = String(settings.port)
          }}
          className={inputClass}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-gray-500">
        {t('lanSync.name')}
        <input
          defaultValue={settings.name}
          maxLength={LAN_NAME_MAX}
          onKeyDown={blurOnEnter}
          onBlur={(e) => {
            const name = e.target.value.trim()
            if (name && name !== settings.name) void save({ name })
          }}
          className={inputClass}
        />
      </label>
      <label className="col-span-2 flex flex-col gap-1 text-xs text-gray-500">
        {t('lanSync.secret')}
        <input
          type="password"
          defaultValue={settings.secret}
          onKeyDown={blurOnEnter}
          onBlur={(e) => {
            if (e.target.value !== settings.secret) void save({ secret: e.target.value })
          }}
          className={inputClass}
        />
        <span className="text-gray-600">{t('lanSync.secretHint')}</span>
      </label>
    </div>
  )
}

function useServerSearch() {
  const [servers, setServers] = useState<LanServerInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [searching, runSearch] = useBusy()

  const run = (port: number) => runSearch(async () => {
    setError(null)
    try {
      setServers(await window.electronAPI.lanSync.discover(port))
    } catch (err) {
      setServers(null)
      setError(lanErrorText(ipcMessage(err)))
    }
  })

  return { servers, error, searching, run }
}

interface ManualServer {
  address: string
  port: number
}

interface ClientSectionProps {
  settings: Settings
  manual: ManualServer
  setManual: (manual: ManualServer) => void
  search: ReturnType<typeof useServerSearch>
  save: Save
}

function ClientSection({ settings, manual, setManual, search, save }: ClientSectionProps) {
  function pick({ address, port }: LanServerInfo) {
    setManual({ address, port })
    void save({ serverAddress: address, serverPort: port, role: 'client' })
  }

  return (
    <div className="mt-3 max-w-md space-y-3">
      <p className="text-xs text-gray-500">{t('lanSync.clientHint')}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => void search.run(settings.port)}
          disabled={search.searching || !isPort(settings.port)}
          className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50"
        >
          {search.searching ? <Loader2 size={14} className="animate-spin" /> : <Radar size={14} />}
          {search.searching ? t('lanSync.searching') : t('lanSync.search')}
        </button>
        <input
          value={manual.address}
          onChange={(e) => setManual({ ...manual, address: e.target.value })}
          placeholder={t('lanSync.manualAddress')}
          className={`min-w-0 flex-1 ${inputClass}`}
        />
        <input
          type="number"
          min={LAN_MIN_PORT}
          max={65535}
          value={manual.port}
          onChange={(e) => setManual({ ...manual, port: Number(e.target.value) })}
          aria-label={t('lanSync.port')}
          className={`w-20 ${inputClass}`}
        />
        <button
          disabled={!isPort(manual.port)}
          onClick={() => void save({ serverAddress: manual.address.trim(), serverPort: manual.port, role: 'client' })}
          className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-40"
        >
          <RefreshCw size={14} />
          {t('lanSync.connect')}
        </button>
      </div>

      {search.error && <p className="text-xs text-red-400">{search.error}</p>}
      {search.servers && search.servers.length === 0 && (
        <p className="text-xs text-gray-500">{t('lanSync.noneFound', { port: LAN_DEFAULT_PORT })}</p>
      )}
      {search.servers && search.servers.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-gray-500">{t('lanSync.serversFound')}</p>
          {search.servers.map((server) => (
            <ServerRow
              key={`${server.address}:${server.port}`}
              server={server}
              selected={server.address === settings.serverAddress && server.port === settings.serverPort}
              onPick={() => pick(server)}
            />
          ))}
        </div>
      )}
      <p className="text-xs text-gray-600">{t('lanSync.clientNote')}</p>
    </div>
  )
}

export default function LanSyncSettings() {
  const { showToast } = useToast()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [status, setStatus] = useState<LanSyncStatus | null>(null)
  const [manual, setManual] = useState<ManualServer>({ address: '', port: LAN_MIN_PORT })
  const search = useServerSearch()

  useEffect(() => {
    const api = window.electronAPI.lanSync
    void api.get().then((loaded) => {
      setSettings(loaded.settings)
      setManual({ address: loaded.settings.serverAddress, port: loaded.settings.serverPort })
      setStatus(loaded.status)
    })
    return window.electronAPI.on.lanSyncStatus(setStatus)
  }, [])

  if (!settings || !status) return null

  async function save(patch: Partial<Settings>) {
    try {
      const saved = await window.electronAPI.lanSync.set(patch)
      setSettings(saved.settings)
      setStatus(saved.status)
    } catch (error) {
      showToast(lanErrorText(ipcMessage(error)), { warning: true })
    }
  }

  const line = statusText(status)

  return (
    <Advanced inUse={settings.role !== 'off'}>
    <SettingsCard title={t('lanSync.title')} hint={t('lanSync.hint')}>
      <div className="flex flex-wrap gap-2">
        {LAN_SYNC_ROLES.map((role) => (
          <button
            key={role}
            onClick={() => void save({ role })}
            className={`rounded-lg px-3 py-1.5 text-sm ${
              settings.role === role ? 'bg-accent-500 text-white' : 'bg-fg/5 text-gray-300 hover:bg-fg/10'
            }`}
          >
            {t(`lanSync.role.${role}`)}
          </button>
        ))}
      </div>

      <IdentityFields settings={settings} save={save} />
      {!isPort(settings.port) && <p className="mt-2 text-xs text-red-400">{t('lanSync.err.invalidPort')}</p>}

      {settings.role === 'server' && (
        <>
          <p className="mt-3 text-xs text-gray-500">{t('lanSync.serverHint')}</p>
          <ToggleRow
            on={settings.clientControl}
            onToggle={() => void save({ clientControl: !settings.clientControl })}
            hint={t('lanSync.clientControlHint')}
          >
            <span className="text-sm text-gray-300">{t('lanSync.clientControl')}</span>
          </ToggleRow>
        </>
      )}

      {settings.role === 'client' && (
        <ClientSection settings={settings} manual={manual} setManual={setManual} search={search} save={save} />
      )}

      {(status.state === 'serving' || status.state === 'connected' || status.wallpapersPaused) && (
        <PlaybackControls status={status} />
      )}

      {line && (
        <p className={`mt-3 text-xs ${status.state === 'error' ? 'text-red-400' : 'text-gray-400'}`}>{line}</p>
      )}
    </SettingsCard>
    </Advanced>
  )
}
