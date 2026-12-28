import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { LwePrebuiltTarget, LinuxDistro } from '@shared/types'
import { ipcMessage } from '@shared/ipcError'
import { invalidateEngine, lweStatusQuery, useConfig, useEngineInstall, useLweInstallProgress } from '../../hooks/queries'
import { t } from '../../i18n'
import { useConfigToggle } from '../../hooks/useConfigToggle'
import { useBusy } from '../../hooks/useBusy'
import { useTransientFlag } from '../../hooks/useTransientFlag'
import { useDraft } from './useSavedText'

export function useLweSettings() {
  const queryClient = useQueryClient()
  const { data: lweStatus = null } = useQuery({ ...lweStatusQuery, staleTime: 0 })
  const { data: editorStatus = null } = useQuery({ queryKey: ['editor-status'], queryFn: () => window.electronAPI.editor.status(), staleTime: 0 })
  const [editorMsg, setEditorMsg] = useState<string | null>(null)
  const config = useConfig()
  const [savingRepo, runSaveRepo] = useBusy()
  const repoUrl = useDraft(config?.lweRepoUrl ?? '', savingRepo)
  const repoBranch = useDraft(config?.lweRepoBranch ?? '', savingRepo)
  const cmakeArgs = useDraft(config?.lweCmakeArgs ?? '', savingRepo)
  const [repoSaved, flashRepoSaved, setRepoSaved] = useTransientFlag(2000)
  const { progress: lweProgress, setProgress: setLweProgress, run: runLweInstall } = useLweInstallProgress()
  const { install: installPrebuilt } = useEngineInstall()
  const lweInstalling = lweProgress !== null && !['done', 'error', 'installing-deps'].includes(lweProgress.stage)
  const depsInstalling = lweProgress?.stage === 'installing-deps'
  const [distro, setDistro] = useState<LinuxDistro | null>(null)
  const { data: libnodeNeeded = false } = useQuery<boolean>({
    queryKey: ['lwe-libnode-needed'],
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
  const killLweOnQuit = useConfigToggle('killLweOnQuit', (value) => window.electronAPI.config.setKillLweOnQuit(value))
  const skipPlaylistResume = useConfigToggle('skipPlaylistResume', (value) => window.electronAPI.config.setSkipPlaylistResume(value))
  const pauseWallpaperWithPlaylist = useConfigToggle('pauseWallpaperWithPlaylist', (value) => window.electronAPI.config.setPauseWallpaperWithPlaylist(value))
  const freshProcessOnPathChange = useConfigToggle('freshProcessOnPathChange', (value) => window.electronAPI.config.setFreshProcessOnPathChange(value))
  const stopPlaylistsOnKillAll = useConfigToggle('stopPlaylistsOnKillAll', (value) => window.electronAPI.config.setStopPlaylistsOnKillAll(value))
  const forgetOnKillAll = useConfigToggle('forgetOnKillAll', (value) => window.electronAPI.config.setForgetOnKillAll(value))

  useEffect(() => {
    window.electronAPI.lwe.detectDistro().then(setDistro).catch(console.error)
    window.electronAPI.lwe.prebuiltTarget().then(setPrebuiltTarget).catch(console.error)
  }, [])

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

  const saveRepo = () => runSaveRepo(async () => {
    await window.electronAPI.config.setLweRepo(repoUrl.text.trim() || null, repoBranch.text.trim() || null)
    await window.electronAPI.config.setLweCmakeArgs(cmakeArgs.text.trim() || null)
    await queryClient.invalidateQueries({ queryKey: ['config'] })
    for (const field of [repoUrl, repoBranch, cmakeArgs]) field.drop()
  })

  async function handleSaveRepo() {
    await saveRepo()
    flashRepoSaved()
  }

  function handleInstallLwe() {
    return runLweInstall(
      { stage: 'cloning', message: t('lwe.startingInstall'), percentage: 0 },
      async () => {
        await saveRepo()
        await window.electronAPI.lwe.install()
      },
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
        // the line of an earlier install would go on saying that it is there
        if (result.ok) setLweProgress(null)
        invalidateEngine(queryClient)
      } catch (err) {
        setUninstallMsg(t('lwe.uninstallFailed', { error: ipcMessage(err) }))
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
        setKillMsg(t('setup.failed', { error: ipcMessage(err) }))
      }
    })
  }

  const isBusy = lweInstalling || depsInstalling || uninstalling

  return {
    lweStatus,
    editorStatus,
    editorMsg,
    repoUrl,
    repoBranch,
    cmakeArgs,
    defaultLweRepo: config?.defaultLweRepoUrl ?? '',
    repoSaved,
    setRepoSaved,
    lweProgress,
    lweInstalling,
    depsInstalling,
    distro,
    libnodeNeeded,
    prebuiltTarget,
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
    handleInstallPrebuilt: () => installPrebuilt(),
    handleUninstallLwe,
    handleOpenEditor,
    handleKillAllLwe
  }
}

export type LweSettings = ReturnType<typeof useLweSettings>
