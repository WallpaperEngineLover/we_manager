import { AlertTriangle } from 'lucide-react'
import { dismissLostVotes, useLostVotes } from '../../hooks/useLostVotesNotice'
import { t } from '../../i18n'
import NoticeBar from './NoticeBar'

export default function LostVotesNotice() {
  const { gone, kept } = useLostVotes()
  if (gone.length + kept.length === 0) return null

  return (
    <NoticeBar
      role="status"
      icon={<AlertTriangle size={16} className="shrink-0 text-amber-400" />}
      onDismiss={dismissLostVotes}
      dismissTitle={t('update.dismiss')}
    >
      {gone.length > 0 && <span className="block">{t('vote.lost', { count: gone.length })}</span>}
      {kept.length > 0 && <span className="block">{t('vote.lostKept', { count: kept.length })}</span>}
    </NoticeBar>
  )
}
