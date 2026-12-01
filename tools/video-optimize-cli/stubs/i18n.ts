import { translate, type MessageKey, type Params } from '@shared/i18n'

export function t(key: MessageKey, params?: Params): string {
  return translate('en', key, params)
}
