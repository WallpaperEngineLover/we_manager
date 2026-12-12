import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, Type, X } from 'lucide-react'
import { useFontAdd } from '../../hooks/useFontAdd'
import { t } from '../../i18n'

const COLLAPSED_COUNT = 2

export default function FontSettings() {
  const [expanded, setExpanded] = useState(false)
  const { data: fonts = [] } = useQuery({
    queryKey: ['user-fonts'],
    queryFn: () => window.electronAPI.fonts.list(),
    staleTime: Infinity
  })
  const { status, setStatus, add, refresh } = useFontAdd((count) => t('fonts.added', { count }))

  async function handleRemove(name: string) {
    await window.electronAPI.fonts.remove(name)
    setStatus(null)
    await refresh()
  }

  const hidden = fonts.length - COLLAPSED_COUNT
  const shown = expanded || hidden <= 0 ? fonts : fonts.slice(0, COLLAPSED_COUNT)

  return (
    <div>
      <label className="block text-xs font-medium uppercase tracking-wide text-gray-500">
        {t('fonts.title')}
      </label>
      <p className="mt-1 text-xs text-gray-600">{t('fonts.description')}</p>
      {fonts.length > 0 && (
        <ul className="mt-2 space-y-1">
          {shown.map((font) => (
            <li key={font.name} className="flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-200">
              <Type size={14} className="shrink-0 text-gray-500" />
              <span className="flex-1 truncate">{font.name}</span>
              <span className="text-xs text-gray-500">{(font.size / 1024 / 1024).toFixed(1)} MB</span>
              <button
                onClick={() => void handleRemove(font.name)}
                title={t('fonts.remove')}
                className="rounded p-0.5 text-gray-500 hover:bg-fg/10 hover:text-gray-200"
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="mt-1 flex items-center gap-1 rounded px-1 py-0.5 text-xs text-gray-500 hover:text-gray-200"
        >
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {expanded ? t('fonts.showLess') : t('fonts.more', { count: hidden })}
        </button>
      )}
      <button
        onClick={() => void add()}
        className="mt-3 flex items-center gap-2 rounded-lg bg-fg/5 px-3 py-2 text-sm text-gray-300 hover:bg-fg/10"
      >
        <Type size={16} />
        {t('fonts.add')}
      </button>
      {status && <p className="mt-2 text-xs text-gray-500">{status}</p>}
    </div>
  )
}
