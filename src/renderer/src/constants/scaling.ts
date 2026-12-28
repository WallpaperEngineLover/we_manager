import type { MessageKey } from '@shared/i18n'
import type { ScalingMode } from '@shared/types'

export const SCALING_OPTIONS: { value: ScalingMode; label: MessageKey }[] = [
  { value: 'default', label: 'detail.scalingDefault' },
  { value: 'stretch', label: 'detail.scalingStretch' },
  { value: 'fill', label: 'detail.scalingFill' },
  { value: 'fit', label: 'detail.scalingFit' },
  { value: 'center', label: 'detail.scalingCenter' },
  { value: 'free', label: 'detail.scalingFree' }
]
