import type { WorkshopItem } from '@shared/types'
import { formatFileSize } from '../../utils/format'
import { t } from '../../i18n'
import type { DownloadSize } from './WorkshopContextMenu'

export function downloadSizeFor(
  ids: string[],
  itemById: Map<string, WorkshopItem>,
  libraryIdSet: Set<string>,
  queued: { has: (id: string) => boolean }
): DownloadSize | null {
  let bytes = 0
  let count = 0
  let unknown = 0
  for (const id of ids) {
    const item = itemById.get(id)
    if (item?.isSubscribed || libraryIdSet.has(id) || queued.has(id)) continue
    count++
    if (item?.fileSize) bytes += item.fileSize
    else unknown++
  }
  if (count === 0) return null
  const size = formatFileSize(bytes)
  if (!size) return { label: t('workshop.sizeUnknown'), title: t('workshop.toDownloadNoSize', { count }) }
  const label = unknown > 0 ? `${size}+` : size
  let title = t('workshop.toDownload', { count, size })
  if (unknown > 0) title += ' ' + t('workshop.withoutSize', { count: unknown })
  if (count < ids.length) title += ', ' + t('workshop.alreadyQueued', { count: ids.length - count })
  return { label, title }
}
