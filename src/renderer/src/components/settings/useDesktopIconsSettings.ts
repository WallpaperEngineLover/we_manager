import { useEffect, useState } from 'react'
import type { DesktopIconsStatus } from '@shared/types'
import { useBoolSetting } from '../../hooks/useBoolSetting'

export function useDesktopIconsSettings() {
  const [desktopIconsStatus, setDesktopIconsStatus] = useState<DesktopIconsStatus | null>(null)
  const [desktopIconsInstall, setDesktopIconsInstall] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const auto = useBoolSetting((value) => window.electronAPI.desktopIcons.setAuto(value), true)
  const enabled = useBoolSetting(async (value) => {
    await window.electronAPI.desktopIcons.setEnabled(value)
    await refreshStatus()
  })

  async function refreshStatus() {
    setDesktopIconsStatus(await window.electronAPI.desktopIcons.getStatus())
    // a missing module only shows once the overlay process has run
    setTimeout(() => void window.electronAPI.desktopIcons.getStatus().then(setDesktopIconsStatus).catch(console.error), 3000)
  }

  useEffect(() => {
    window.electronAPI.desktopIcons.getEnabled().then(enabled.set).catch(console.error)
    window.electronAPI.desktopIcons.getAuto().then(auto.set).catch(console.error)
    window.electronAPI.desktopIcons.getStatus().then(setDesktopIconsStatus).catch(console.error)
  }, [])

  async function handleDesktopIconsInstall() {
    setDesktopIconsInstall({ busy: true })
    const result = await window.electronAPI.desktopIcons.installDeps()
    setDesktopIconsInstall({ busy: false, error: result.ok ? undefined : result.error })
    await refreshStatus()
  }

  return {
    desktopIconsEnabled: enabled.on,
    desktopIconsStatus,
    desktopIconsInstall,
    desktopIconsAuto: auto.on,
    handleDesktopIconsToggle: enabled.toggle,
    handleDesktopIconsInstall,
    handleDesktopIconsAutoToggle: auto.toggle
  }
}

export type DesktopIconsSettings = ReturnType<typeof useDesktopIconsSettings>
