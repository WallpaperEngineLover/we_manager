import SettingsCard from './SettingsCard'
import HotkeyEditor from '../common/HotkeyEditor'
import { t } from '../../i18n'

export default function HotkeySettings() {
  return (
    <SettingsCard title={t('hotkeys.title')}>
      <HotkeyEditor />
    </SettingsCard>
  )
}
