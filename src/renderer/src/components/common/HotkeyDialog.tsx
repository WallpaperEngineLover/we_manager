import PromptDialog from './PromptDialog'
import HotkeyEditor from './HotkeyEditor'
import { t } from '../../i18n'

export default function HotkeyDialog({ onClose }: { onClose: () => void }) {
  return (
    <PromptDialog titleId="hotkeys-title" onCancel={onClose}>
      <h3 id="hotkeys-title" className="text-sm font-semibold text-gray-100">{t('hotkeys.title')}</h3>
      <div className="mt-2 max-h-[70vh] overflow-y-auto pr-1">
        <HotkeyEditor />
      </div>
      <div className="mt-3 flex justify-end">
        <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-gray-300 hover:bg-fg/5">
          {t('common.close')}
        </button>
      </div>
    </PromptDialog>
  )
}
