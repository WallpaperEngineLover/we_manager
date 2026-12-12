import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { AppConfigSnapshot as AppConfig, EditorStatus, LweStatus, LwePrebuiltTarget, LinuxDistro } from '@shared/types'
import { useLweInstallProgress } from '../../hooks/queries'
import { t } from '../../i18n'
import { useBoolSetting } from '../../hooks/useBoolSetting'
import { useBusy } from '../../hooks/useBusy'
import { useTransientFlag } from '../../hooks/useTransientFlag'

export function useLweSettings() {
  const [lweStatus, setLweStatus] = useState<LweStatus | null>(null)
  const [editorStatus, setEditorStatus] = useState<EditorStatus | null>(null)
  const [editorMsg, setEditorMsg] = useState<string | null>(null)
  const [lweRepoUrl, setLweRepoUrl] = useState('')
  const [lweRepoBranch, setLweRepoBranch] = useState('')
  const [lweCmakeArgs, setLweCmakeArgs] = useState('')
  const [defaultLweRepo, setDefaultLweRepo] = useState('')
  const [repoSaved, flashRepoSaved, setRepoSaved] = useTransientFlag(2000)
  const { progress: lweProgress, run: runLweInstall } = useLweInstallProgress()
  const lweInstalling = lweProgress !== null && !['done', 'error', 'installing-deps'].includes(lweProgress.stage)
  const depsInstalling = lweProgress?.stage === 'installing-deps'
  const [distro, setDistro] = useState<LinuxDistro | null>(null)
  const { data: libnodeNeeded = false } = useQuery<boolean>({
    queryKey: ['lwe-libnode-needed', lweProgress?.stage],
    queryFn: () => window.electronAPI.lwe.libnodeNeeded()
  })
  const [prebuiltTarget, setPrebuiltTarget] = useState<LwePrebuiltTarget | null>(null)
  const [showSourceBuild, setShowSourceBuild] = useState(false)
  const engineManaged = prebuiltTarget?.managed === true
  const sourceBuildVisible = !engineManaged && (showSourceBuild || prebuiltTarget?.supported === false)
  const [uninstalling, runUninstall] = useBusy()
  const [uninstallMsg, setUninstallMsg] = useState<string | null>(null)
  const [killingLwe, runKill] = useBusy()
  const [killMsg, setKillMsg] = useState<string | null>(null)
  const killLweOnQuit = useBoolSetting((value) => window.electronAPI.config.setKillLweOnQuit(value))
  const skipPlaylistResume = useBoolSetting((value) => window.electronAPI.config.setSkipPlaylistResume(value))
  const pauseWallpaperWithPlaylist = useBoolSetting((value) => window.electronAPI.config.setPauseWallpaperWithPlaylist(value))
  const freshProcessOnPathChange = useBoolSetting((value) => window.electronAPI.config.setFreshProcessOnPathChange(value))
  const stopPlaylistsOnKillAll = useBoolSetting((value) => window.electronAPI.config.setStopPlaylistsOnKillAll(value))
  const forgetOnKillAll = useBoolSetting((value) => window.electronAPI.config.setForgetOnKillAll(value))

  function applyConfig(cfg: AppConfig) {
    setLweRepoUrl(cfg.lweRepoUrl ?? '')
    setLweRepoBranch(cfg.lweRepoBranch ?? '')
    setLweCmakeArgs(cfg.lweCmakeArgs ?? '')
    setDefaultLweRepo(cfg.defaultLweRepoUrl)
    killLweOnQuit.set(cfg.killLweOnQuit)
    skipPlaylistResume.set(cfg.skipPlaylistResume)
    pauseWallpaperWithPlaylist.set(cfg.pauseWallpaperWithPlaylist)
    freshProcessOnPathChange.set(cfg.freshProcessOnPathChange)
    stopPlaylistsOnKillAll.set(cfg.stopPlaylistsOnKillAll)
    forgetOnKillAll.set(cfg.forgetOnKillAll)
  }

  useEffect(() => {
    window.electronAPI.lwe.status().then(setLweStatus).catch(console.error)
    window.electronAPI.editor.status().then(setEditorStatus).catch(console.error)
    window.electronAPI.lwe.detectDistro().then(setDistro).catch(console.error)
    window.electronAPI.lwe.prebuiltTarget().then(setPrebuiltTarget).catch(console.error)
  }, [])

  useEffect(() => {
    if (lweProgress?.stage === 'done' || lweProgress?.stage === 'error') {
      window.electronAPI.lwe.status().then(setLweStatus).catch(console.error)
      window.electronAPI.editor.status().then(setEditorStatus).catch(console.error)
    }
  }, [lweProgress])

  function handleInstallDeps() {
    return runLweInstall(
      { stage: 'installing-deps', message: t('lwe.startingDeps'), percentage: 0 },
      () => window.electronAPI.lwe.installDeps(),
      'lwe.depsFailed'
    )
  }

  function handleInstallLibnode() {
    return runLweInstall(
      { stage: 'installing-deps', message: t('lwe.lookingUpLibnode'), percentage: 0 },
      () => window.electronAPI.lwe.installLibnode(),
      'lwe.libnodeFailed'
    )
  }

  async function handleSaveRepo() {
    await window.electronAPI.config.setLweRepo(lweRepoUrl.trim() || null, lweRepoBranch.trim() || null)
    await window.electronAPI.config.setLweCmakeArgs(lweCmakeArgs.trim() || null)
    flashRepoSaved()
  }

  function handleInstallLwe() {
    return runLweInstall(
      { stage: 'cloning', message: t('lwe.startingInstall'), percentage: 0 },
      async () => {
        await window.electronAPI.config.setLweRepo(lweRepoUrl.trim() || null, lweRepoBranch.trim() || null)
        await window.electronAPI.config.setLweCmakeArgs(lweCmakeArgs.trim() || null)
        await window.electronAPI.lwe.install()
      },
      'lwe.installFailed'
    )
  }

  function handleInstallPrebuilt() {
    return runLweInstall(
      { stage: 'downloading', message: t('lwe.startingDownload'), percentage: 0 },
      () => window.electronAPI.lwe.installPrebuilt(),
      'lwe.installFailed'
    )
  }

  async function handleUninstallLwe() {
    if (!confirm(t('lwe.uninstallConfirm'))) return
    setUninstallMsg(null)
    await runUninstall(async () => {
      try {
        const result = await window.electronAPI.lwe.uninstall()
        setUninstallMsg(result.message)
        window.electronAPI.lwe.status().then(setLweStatus).catch(console.error)
      } catch (err) {
        setUninstallMsg(t('lwe.uninstallFailed', { error: (err as Error).message }))
      }
    })
  }

  async function handleOpenEditor() {
    setEditorMsg(null)
    const result = await window.electronAPI.editor.launch()
    if (!result.ok) setEditorMsg(t('settings.editorFailed', { error: result.message ?? '' }))
  }

  async function handleKillAllLwe() {
    setKillMsg(null)
    await runKill(async () => {
      try {
        const result = await window.electronAPI.lwe.killAll()
        setKillMsg(result.message)
      } catch (err) {
        setKillMsg(t('setup.failed', { error: (err as Error).message }))
      }
    })
  }

  const isBusy = lweInstalling || depsInstalling || uninstalling

  return {
    applyConfig,
    lweStatus,
    editorStatus,
    editorMsg,
    lweRepoUrl,
    setLweRepoUrl,
    lweRepoBranch,
    setLweRepoBranch,
    lweCmakeArgs,
    setLweCmakeArgs,
    defaultLweRepo,
    repoSaved,
    setRepoSaved,
    lweProgress,
    lweInstalling,
    depsInstalling,
    distro,
    libnodeNeeded,
    prebuiltTarget,
    showSourceBuild,
    setShowSourceBuild,
    engineManaged,
    sourceBuildVisible,
    uninstalling,
    uninstallMsg,
    killingLwe,
    killMsg,
    killLweOnQuit,
    skipPlaylistResume,
    pauseWallpaperWithPlaylist,
    freshProcessOnPathChange,
    stopPlaylistsOnKillAll,
    forgetOnKillAll,
    isBusy,
    handleInstallDeps,
    handleInstallLibnode,
    handleSaveRepo,
    handleInstallLwe,
    handleInstallPrebuilt,
    handleUninstallLwe,
    handleOpenEditor,
    handleKillAllLwe
  }
}

export type LweSettings = ReturnType<typeof useLweSettings>
