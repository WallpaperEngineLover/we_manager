import { useSyncExternalStore } from 'react'
import { Cpu, Library, Monitor, Palette, Settings, Gauge, Clapperboard, Wrench, type LucideIcon } from 'lucide-react'
import ResizableWidth from '../common/ResizableWidth'
import Toggle from '../common/Toggle'
import { setShowAdvanced, useShowAdvanced } from '../../hooks/useAdvancedSettings'
import { readStored, writeStored } from '../../utils/storage'
import { t } from '../../i18n'

const wideQuery = window.matchMedia('(min-width: 768px)')

function subscribeWide(listener: () => void): () => void {
  wideQuery.addEventListener('change', listener)
  return () => { wideQuery.removeEventListener('change', listener) }
}

function useWideLayout(): boolean {
  return useSyncExternalStore(subscribeWide, () => wideQuery.matches)
}

export type SettingsTab = 'appearance' | 'library' | 'engine' | 'display' | 'performance' | 'videoDefaults' | 'system' | 'troubleshooting'

export const TABS: { id: SettingsTab; icon: LucideIcon }[] = [
  { id: 'appearance', icon: Palette },
  { id: 'library', icon: Library },
  { id: 'engine', icon: Cpu },
  { id: 'display', icon: Monitor },
  { id: 'performance', icon: Gauge },
  { id: 'videoDefaults', icon: Clapperboard },
  { id: 'system', icon: Settings },
  { id: 'troubleshooting', icon: Wrench }
]

const STORAGE_KEY = 'settingsTab'

export function loadSettingsTab(): SettingsTab {
  const stored = readStored(STORAGE_KEY)
  if (TABS.some((tab) => tab.id === stored)) return stored as SettingsTab
  return 'appearance'
}

export function saveSettingsTab(tab: SettingsTab): void {
  writeStored(STORAGE_KEY, tab)
}

export default function SettingsTabs({ active, onChange }: { active: SettingsTab | null; onChange: (tab: SettingsTab) => void }) {
  const wide = useWideLayout()
  const showAdvanced = useShowAdvanced()
  const advanced = (
    <label
      className="order-first flex shrink-0 cursor-pointer items-center gap-3 px-7 pt-3 text-sm text-gray-400 md:order-none md:border-t md:border-fg/5 md:px-6 md:py-4"
      title={t('settings.advancedHint')}
    >
      <Toggle on={showAdvanced} onClick={() => { setShowAdvanced(!showAdvanced) }} />
      <span>{t('settings.advanced')}</span>
    </label>
  )
  const tabs = (
    <nav
      role="tablist"
      aria-orientation="vertical"
      className="flex shrink-0 gap-1 overflow-x-auto px-4 pb-2 pt-4 md:flex-col md:overflow-x-visible md:px-3 md:pb-4"
    >
      <h2 className="hidden px-3 pb-3 text-lg font-semibold text-gray-100 md:block">{t('nav.settings')}</h2>
      {TABS.map(({ id, icon: Icon }) => {
        const selected = id === active
        return (
          <button
            key={id}
            role="tab"
            aria-selected={selected}
            onClick={() => { onChange(id) }}
            className={
              'flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors ' +
              (selected
                ? 'bg-accent-500/15 text-accent-300 ring-1 ring-accent-500/25'
                : 'text-gray-400 hover:bg-fg/5 hover:text-gray-200')
            }
          >
            <Icon size={18} strokeWidth={selected ? 2.2 : 1.8} className="shrink-0" />
            <span className="whitespace-nowrap md:whitespace-normal">{t(`settings.tab.${id}`)}</span>
          </button>
        )
      })}
    </nav>
  )
  const nav = (
    <div className="flex shrink-0 flex-col md:w-full md:overflow-y-auto md:border-r md:border-fg/5">
      {tabs}
      {advanced}
    </div>
  )
  if (!wide) return nav
  return (
    <ResizableWidth storageKey="we-settings-tabs-width" defaultWidth={208} min={160} max={400} edge="right">
      {nav}
    </ResizableWidth>
  )
}
