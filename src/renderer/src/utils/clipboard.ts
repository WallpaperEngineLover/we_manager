import { WARNING, type ShowToast } from '../components/common/Toast'
import { t } from '../i18n'

export async function copyIdList(ids: string[], showToast: ShowToast) {
  try {
    await navigator.clipboard.writeText(ids.join('\n'))
    showToast(t('menu.idsCopied'))
  } catch (err) {
    showToast(t('menu.idsCopyFailed', { error: (err as Error).message }), WARNING)
  }
}
