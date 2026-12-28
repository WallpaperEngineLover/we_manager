import type { ReactNode } from 'react'
import { FolderOpen } from 'lucide-react'
import { ToolbarButton } from '../common/GridControls'
import { t } from '../../i18n'
import { SaveButton, SettingField, textInputClass } from './SettingsCard'
import type { SavedFolder, SavedText } from './useSavedText'

export function SavedNumberField({ field, label, hint, min, max, placeholder, unit, width }: {
  field: SavedText
  label: string
  hint: string
  min: number
  max?: number
  placeholder?: string
  unit?: string
  width: string
}) {
  return (
    <SettingField label={label} hint={hint}>
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={min}
          max={max}
          placeholder={placeholder}
          value={field.text}
          onChange={(e) => { field.edit(e.target.value) }}
          onKeyDown={(e) => void (e.key === 'Enter' && field.submit())}
          className={`${width} ${textInputClass}`}
        />
        {unit && <span className="text-sm text-gray-500">{unit}</span>}
        <SaveButton saved={field.saved} onClick={() => void field.submit()} />
      </div>
      {field.refused && <p className="mt-1 text-xs text-red-400">{max === undefined ? t('settings.numberMin', { min }) : t('settings.numberRange', { min, max })}</p>}
    </SettingField>
  )
}

export function FolderInput({ value, onChange, onBrowse, placeholder }: {
  value: string
  onChange: (value: string) => void
  onBrowse: () => void
  placeholder?: string
}) {
  return (
    <div className="mt-2 flex gap-2">
      <input
        type="text"
        value={value}
        onChange={(e) => { onChange(e.target.value) }}
        placeholder={placeholder}
        className={`flex-1 ${textInputClass}`}
      />
      <ToolbarButton onClick={onBrowse} icon={<FolderOpen size={16} />}>
        {t('common.browse')}
      </ToolbarButton>
    </div>
  )
}

export function SavedFolderField({ field, placeholder, busy, children }: { field: SavedFolder; placeholder?: string; busy?: boolean; children?: ReactNode }) {
  return (
    <>
      <FolderInput value={field.text} onChange={field.edit} onBrowse={() => void field.browse()} placeholder={placeholder} />
      {children}
      {field.error && <p className="mt-2 text-xs text-red-400">{field.error}</p>}
      <SaveButton saved={field.saved} onClick={() => void field.submit()} disabled={!field.text || busy} className="mt-3" />
    </>
  )
}
