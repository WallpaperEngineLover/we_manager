import { Terminal } from 'lucide-react'
import { t, tn } from '../../../i18n'
import { blurOnEnter } from '../../../utils/dom'
import Advanced from '../Advanced'
import SidebarSection, { CustomBadge } from './SidebarSection'
import type { SceneSectionProps } from './sidebarPersist'
import { useDraftCommit } from './useDraftCommit'

export default function CustomArgsSection({ meta, localPath, lweInstalled, persist }: SceneSectionProps) {
  const saved = meta?.customArgs ?? ''
  const { value: customArgs, setDraft, committing, commit } = useDraftCommit(saved, (value) => persist({ customArgs: value || undefined }))

  if (!(localPath && lweInstalled && meta?.type && meta.type !== 'application')) return null

  return (
    <Advanced inUse={!!meta.customArgs}>
      <SidebarSection
        icon={Terminal}
        title={t('detail.customArgs')}
        busy={committing}
        defaultOpen={customArgs !== ''}
        badge={customArgs !== '' && <CustomBadge label={t('thumb.customBadge')} />}
      >
        <p className="mt-1.5 text-[11px] text-gray-600">
          {tn('detail.customArgsHint', { example: <code className="text-gray-500">--render-debug skip-effect=726</code> })}
        </p>
        <input
          type="text"
          spellCheck={false}
          value={customArgs}
          disabled={committing}
          onChange={(e) => { setDraft(e.target.value) }}
          onBlur={(e) => { if (e.target.value === saved) setDraft(null); else void commit(e.target.value) }}
          onKeyDown={blurOnEnter}
          placeholder="--render-debug skip-effect=726"
          className="mt-1.5 w-full rounded border border-fg/10 bg-black/30 px-2 py-1 text-xs text-gray-200 placeholder:text-gray-600 focus:border-accent-500/50 focus:outline-none disabled:opacity-50"
        />
      </SidebarSection>
    </Advanced>
  )
}
