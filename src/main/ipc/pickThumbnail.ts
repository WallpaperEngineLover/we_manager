import { IMAGE_EXTENSIONS, withoutDot } from '@shared/constants'
import { pickOne } from '../utils/dialogs'
import { t } from '../i18n'

export async function pickThumbnail(extensions = IMAGE_EXTENSIONS): Promise<string | null> {
  return pickOne({
    properties: ['openFile'],
    title: t('dialog.pickThumbnail'),
    filters: [{ name: t('dialog.images'), extensions: withoutDot(extensions) }]
  })
}
