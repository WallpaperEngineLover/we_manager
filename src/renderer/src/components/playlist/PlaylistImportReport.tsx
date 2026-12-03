import type { PlaylistImportResult } from '@shared/playlistFile'
import PromptDialog from '../common/PromptDialog'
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
    <PromptDialog titleId="playlist-import-title" onCancel={onClose}>
      <h3 id="playlist-import-title" className="text-sm font-semibold text-gray-100">{t(report.folders === undefined ? 'playlist.importTitle' : 'settings.importConfig')}</h3>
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
          <button
            type="button"
            onClick={() => void copyIdList(report.missingIds, showToast)}
            className="rounded-lg px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/5"
          >
            {t('playlist.copyMissing')}
          </button>
        )}
        <button
          type="button"
          autoFocus
          onClick={onClose}
          className="rounded-lg bg-accent-600 px-3 py-1.5 text-sm text-white hover:bg-accent-500"
        >
          {t('common.close')}
        </button>
      </div>
    </PromptDialog>
  )
}
