import { useEffect, useState } from 'react'
import { ipcMessage } from '@shared/ipcError'
import type { DesktopIconsStatus } from '@shared/types'
import { useBoolSetting } from '../../hooks/useBoolSetting'

export function useDesktopIconsSettings() {
  const [desktopIconsStatus, setDesktopIconsStatus] = useState<DesktopIconsStatus | null>(null)
  const [desktopIconsInstall, setDesktopIconsInstall] = useState<{ busy: boolean; error?: string }>({ busy: false })
  const auto = useBoolSetting((value) => window.electronAPI.desktopIcons.setAuto(value), true)
  const afterQuit = useBoolSetting((value) => window.electronAPI.desktopIcons.setAfterQuit(value), true)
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
    window.electronAPI.desktopIcons.getEnabled().then(enabled.load).catch(console.error)
    window.electronAPI.desktopIcons.getAuto().then(auto.load).catch(console.error)
    window.electronAPI.desktopIcons.getAfterQuit().then(afterQuit.load).catch(console.error)
    window.electronAPI.desktopIcons.getStatus().then(setDesktopIconsStatus).catch(console.error)
  }, [])

  async function handleDesktopIconsInstall() {
    setDesktopIconsInstall({ busy: true })
    try {
      const result = await window.electronAPI.desktopIcons.installDeps()
      setDesktopIconsInstall({ busy: false, error: result.ok ? undefined : result.error })
    } catch (err) {
      setDesktopIconsInstall({ busy: false, error: ipcMessage(err) })
    }
    await refreshStatus()
  }

  return {
    enabled,
    auto,
    afterQuit,
    desktopIconsStatus,
    desktopIconsInstall,
    handleDesktopIconsInstall
  }
}

export type DesktopIconsSettings = ReturnType<typeof useDesktopIconsSettings>
