import { PageSizeSelect, Pagination } from '../common/GridControls'
import { t } from '../../i18n'

interface Props {
  pageIgnoredCount: number
  showIgnored: boolean
  setShowIgnored: (update: (show: boolean) => boolean) => void
  totalFiltered: number
  totalResults: number
  pageSize: number
  setPageSize: (size: number) => void
  safePage: number
  totalPages: number
  hasNextPage: boolean
  setPage: (page: number) => void
}

export default function WorkshopResultsFooter({
  pageIgnoredCount,
  showIgnored,
  setShowIgnored,
  totalFiltered,
  totalResults,
  pageSize,
  setPageSize,
  safePage,
  totalPages,
  hasNextPage,
  setPage
}: Props) {
  return (
    <>
      {pageIgnoredCount > 0 && (
        <div className="mt-4 flex items-center justify-center gap-2 border-t border-fg/5 pt-3 text-xs text-gray-500">
          <span>
            {t('workshop.ignoredOnPage', { count: pageIgnoredCount })}
          </span>
          <button
            onClick={() => { setShowIgnored((v) => !v) }}
            className="rounded bg-fg/5 px-2 py-1 text-gray-300 hover:bg-fg/10"
          >
            {showIgnored ? t('workshop.hideIgnored') : t('workshop.showIgnored')}
          </button>
        </div>
      )}
      {totalFiltered > 0 && (
        <div className="mt-4 flex items-center justify-between border-t border-fg/5 pt-3">
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <span>{t('pagination.perPage')}</span>
            <PageSizeSelect value={pageSize} onChange={setPageSize} className="rounded bg-card px-2 py-1 text-gray-300 outline-none" />
          </div>
          <Pagination
            page={safePage}
            totalPages={totalPages}
            canNext={safePage < totalPages || !!hasNextPage}
            onPage={setPage}
          >
            {t('pagination.page', { page: safePage, total: totalPages })}{' '}
            {totalResults > totalFiltered
              ? t('pagination.itemsOfAbout', { count: totalFiltered, total: totalResults })
              : t('pagination.items', { count: totalFiltered })}
          </Pagination>
        </div>
      )}
    </>
  )
}
