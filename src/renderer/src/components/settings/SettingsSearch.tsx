import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { RevealAdvanced } from '../common/Advanced'
import { t } from '../../i18n'
import { TABS, type SettingsTab } from './SettingsTabs'

const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function textOf(section: Element): string {
  const attributes = [...section.querySelectorAll('[title], [placeholder], [aria-label]')].flatMap((el) =>
    ['title', 'placeholder', 'aria-label'].map((name) => el.getAttribute(name) ?? '')
  )
  return plain([section.textContent, ...attributes].join(' '))
}

export function showMatches(root: Element, query: string): boolean {
  const words = plain(query).split(/\s+/).filter(Boolean)
  const matches = (text: string): boolean => words.every((word) => text.includes(word))
  let any = false
  for (const group of root.querySelectorAll<HTMLElement>('[data-settings-tab]')) {
    const whole = matches(plain(group.querySelector('h3')?.textContent ?? ''))
    let shown = false
    for (const section of group.querySelectorAll<HTMLElement>('.settings-sections > :not(.fixed)')) {
      const match = whole || matches(textOf(section))
      section.style.display = match ? '' : 'none'
      shown ||= match
    }
    group.style.display = shown ? '' : 'none'
    any ||= shown
  }
  return any
}

/** Every page at once, reduced to what the query names. The pages themselves are searched, so nothing has to be listed twice */
export default function SettingsSearch({ query, panel }: { query: string; panel: (tab: SettingsTab) => ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const [found, setFound] = useState(true)

  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const update = (): void => { setFound(showMatches(element, query)) }
    update()
    // some sections only appear once their data is loaded
    const observer = new MutationObserver(update)
    observer.observe(element, { childList: true, characterData: true, subtree: true })
    return () => { observer.disconnect() }
  }, [query])

  return (
    <RevealAdvanced.Provider value>
      {!found && <p className="text-sm text-gray-500">{t('settings.searchEmpty')}</p>}
      <div ref={root} className="space-y-8">
        {TABS.map(({ id }) => (
          <div key={id} data-settings-tab={id}>
            <h3 className="mb-3 text-sm font-semibold text-gray-300">{t(`settings.tab.${id}`)}</h3>
            {panel(id)}
          </div>
        ))}
      </div>
    </RevealAdvanced.Provider>
  )
}
