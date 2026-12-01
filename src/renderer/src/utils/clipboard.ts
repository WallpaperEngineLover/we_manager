import { t } from '../i18n'

export async function copyIdList(ids: string[], showToast: (message: string) => void) {
  try {
    await navigator.clipboard.writeText(ids.join('\n'))
    showToast(t('menu.idsCopied'))
  } catch (err) {
    showToast(t('menu.idsCopyFailed', { error: (err as Error).message }))
  }
}
