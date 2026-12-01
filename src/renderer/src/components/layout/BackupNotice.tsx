import { AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react'
import { dismissBackupNotice, useBackupNotice } from '../../hooks/useBackupNotice'
import { t } from '../../i18n'
import NoticeBar from './NoticeBar'

const ICONS = {
  done: <CheckCircle2 size={16} className="shrink-0 text-green-400" />,
  verified: <ShieldCheck size={16} className="shrink-0 text-green-400" />,
  failed: <AlertTriangle size={16} className="shrink-0 text-amber-400" />
}

export default function BackupNotice() {
  const { notice } = useBackupNotice()
  if (!notice) return null

  return (
    <NoticeBar role="status" icon={ICONS[notice.kind]} onDismiss={dismissBackupNotice} dismissTitle={t('update.dismiss')}>
      {t(`backup.notice.${notice.kind}`)}
      {notice.detail && <span className="text-gray-500"> - {notice.detail}</span>}
    </NoticeBar>
  )
}
