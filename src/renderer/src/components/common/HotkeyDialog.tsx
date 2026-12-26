import PromptDialog, { PromptButton } from './PromptDialog'
import HotkeyEditor from './HotkeyEditor'
import { t } from '../../i18n'

export default function HotkeyDialog({ onClose }: { onClose: () => void }) {
  return (
    <PromptDialog title={t('hotkeys.title')} onCancel={onClose}>
      <div className="mt-2 max-h-[70vh] overflow-y-auto pr-1">
        <HotkeyEditor />
      </div>
      <div className="mt-3 flex justify-end">
        <PromptButton onClick={onClose}>
          {t('common.close')}
        </PromptButton>
      </div>
    </PromptDialog>
  )
}
