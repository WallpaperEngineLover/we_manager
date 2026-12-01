import { CloudOff } from 'lucide-react'
import { dismissSteamCheckNotice, useSteamCheckNotice } from '../../hooks/useSteamCheckNotice'
import { t } from '../../i18n'
import NoticeBar from './NoticeBar'

export default function SteamCheckNotice() {
  const { message } = useSteamCheckNotice()
  if (!message) return null

  return (
    <NoticeBar
      icon={<CloudOff size={16} className="shrink-0 text-amber-400" />}
      onDismiss={dismissSteamCheckNotice}
      dismissTitle={t('update.dismiss')}
    >
      {t(message)}
    </NoticeBar>
  )
}
