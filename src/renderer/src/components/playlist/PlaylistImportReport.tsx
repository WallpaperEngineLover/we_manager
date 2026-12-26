import type { PlaylistImportResult } from '@shared/playlistFile'
import PromptDialog, { PromptButton } from '../common/PromptDialog'
import { useToast } from '../common/Toast'
import { copyIdList } from '../../utils/clipboard'
import { t } from '../../i18n'

function problems(report: PlaylistImportResult): string[] {
  const lines: string[] = []
  if (!report.folders && report.imported.length === 0 && report.skipped === 0 && report.already === 0) lines.push(t('playlist.importEmpty'))
  if (report.already > 0) lines.push(t('playlist.importAlready', { count: report.already }))
  if (report.skipped > 0) lines.push(t('playlist.importSkipped', { count: report.skipped }))
  if (report.missingIds.length > 0) lines.push(t('playlist.importMissing', { count: report.missingIds.length }))
  if (report.unmatched > 0) lines.push(t('playlist.importUnmatched', { count: report.unmatched }))
  if (report.neverTitles.length > 0) lines.push(t('playlist.importNever', { titles: report.neverTitles.join(', ') }))
  if (report.repeatTitles.length > 0) lines.push(t('playlist.importRepeats', { titles: report.repeatTitles.join(', ') }))
  return lines
}

export default function PlaylistImportReport({ report, onClose }: { report: PlaylistImportResult; onClose: () => void }) {
  const { showToast } = useToast()

  return (
    <PromptDialog title={t(report.folders === undefined ? 'playlist.importTitle' : 'settings.importConfig')} onCancel={onClose}>
      <p className="mt-1 text-xs text-gray-500">
        {t(report.kind === 'we-manager' ? 'playlist.importFromOwn' : 'playlist.importFromWe')}
      </p>
      {report.imported.length > 0 && (
        <ul className="mt-3 max-h-40 overflow-y-auto text-sm text-gray-200">
          {report.imported.map((p) => (
            <li key={p.id} className="flex justify-between gap-3">
              <span className="truncate">{p.title}</span>
              <span className="shrink-0 text-gray-500">{t('playlist.count', { count: p.count })}</span>
            </li>
          ))}
        </ul>
      )}
      {problems(report).map((line) => (
        <p key={line} className="mt-3 text-xs text-amber-400">{line}</p>
      ))}
      <div className="mt-4 flex justify-end gap-2">
        {report.missingIds.length > 0 && (
          <PromptButton
            onClick={() => void copyIdList(report.missingIds, showToast)}
          >
            {t('playlist.copyMissing')}
          </PromptButton>
        )}
        <PromptButton
          primary
          autoFocus
          onClick={onClose}
        >
          {t('common.close')}
        </PromptButton>
      </div>
    </PromptDialog>
  )
}
