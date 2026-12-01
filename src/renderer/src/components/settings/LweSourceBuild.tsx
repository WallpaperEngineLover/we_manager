import { Save, Download, Loader2, Package } from 'lucide-react'
import type { LinuxDistro } from '@shared/types'
import { t } from '../../i18n'
import type { LweSettings } from './useLweSettings'

const DISTRO_LABELS: Record<LinuxDistro, string> = {
  fedora: 'Fedora / Nobara / RHEL',
  arch: 'Arch / Manjaro / EndeavourOS',
  debian: 'Debian / Ubuntu / Mint / Pop!_OS',
  suse: 'openSUSE / SUSE',
  unknown: 'Unknown'
}

const TEXT_INPUT = 'rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200 outline-none focus:ring-1 focus:ring-accent-500'
const SECONDARY_BUTTON = 'flex items-center gap-2 rounded-lg bg-fg/5 px-4 py-2 text-sm text-gray-300 hover:bg-fg/10 disabled:opacity-50'

export default function LweSourceBuild({ lwe }: { lwe: LweSettings }) {
  const {
    lweStatus,
    lweRepoUrl,
    setLweRepoUrl,
    lweRepoBranch,
    setLweRepoBranch,
    lweCmakeArgs,
    setLweCmakeArgs,
    defaultLweRepo,
    repoSaved,
    setRepoSaved,
    lweInstalling,
    depsInstalling,
    distro,
    libnodeNeeded,
    isBusy,
    handleInstallDeps,
    handleInstallLibnode,
    handleSaveRepo,
    handleInstallLwe
  } = lwe
  const knownDistro = !!distro && distro !== 'unknown'

  const edit = (set: (value: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value)
    setRepoSaved(false)
  }

  return (
    <div className="mt-2 space-y-2 rounded-lg bg-fg/[0.02] p-3">
      <label className="block text-xs text-gray-400">{t('settings.sourceRepo')}</label>
      <p className="text-xs text-gray-600">{t('settings.sourceRepoHint')}</p>
      <input
        type="text"
        value={lweRepoUrl}
        onChange={edit(setLweRepoUrl)}
        placeholder={defaultLweRepo}
        className={`w-full ${TEXT_INPUT}`}
      />
      <div className="flex gap-2 items-center">
        <input
          type="text"
          value={lweRepoBranch}
          onChange={edit(setLweRepoBranch)}
          placeholder={t('settings.branchPlaceholder')}
          className={`w-44 ${TEXT_INPUT}`}
        />
        <button onClick={() => void handleSaveRepo()} className={SECONDARY_BUTTON}>
          <Save size={14} />
          {repoSaved ? t('common.saved') : t('common.save')}
        </button>
      </div>
      <label className="block text-xs text-gray-400">{t('settings.cmakeArgs')}</label>
      <p className="text-xs text-gray-600">{t('settings.cmakeArgsHint')}</p>
      <input
        type="text"
        value={lweCmakeArgs}
        onChange={edit(setLweCmakeArgs)}
        placeholder="-DDISABLE_KDE_FEATURES=ON"
        className={`w-full ${TEXT_INPUT} font-mono`}
      />

      {knownDistro && (
        <p className="text-xs text-gray-500">
          {t('settings.detected')} {DISTRO_LABELS[distro]}
        </p>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          onClick={() => void handleInstallDeps()}
          disabled={isBusy || !knownDistro}
          title={knownDistro ? undefined : t('lwe.noDistro')}
          className={SECONDARY_BUTTON}
        >
          {depsInstalling ? <Loader2 size={14} className="animate-spin" /> : <Package size={14} />}
          {depsInstalling ? t('lwe.installingDeps') : t('lwe.installDeps')}
        </button>

        {libnodeNeeded && (
          <button onClick={() => void handleInstallLibnode()} disabled={isBusy} title={t('lwe.installLibnodeHint')} className={SECONDARY_BUTTON}>
            <Download size={14} />
            {t('lwe.installLibnode')}
          </button>
        )}

        <button onClick={() => void handleInstallLwe()} disabled={isBusy} className={SECONDARY_BUTTON}>
          {lweInstalling ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          {lweInstalling ? t('lwe.building') : lweStatus?.installed ? t('lwe.rebuild') : t('lwe.build')}
        </button>
      </div>

      <p className="text-xs text-gray-600">{t('settings.buildHint')}</p>

      {distro === 'unknown' && <p className="text-xs text-yellow-500/80">{t('settings.unknownDistro')}</p>}
    </div>
  )
}
