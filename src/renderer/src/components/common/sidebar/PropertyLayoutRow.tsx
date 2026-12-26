import { createElement, type ReactNode } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  Clock,
  Heart,
  ImageIcon,
  Info,
  Link,
  type LucideIcon,
  Music,
  Settings,
  Star,
  X,
  XCircle
} from 'lucide-react'
import clsx from 'clsx'
import type { LweProperty } from '@shared/types'
import { unescapeHtml } from '@shared/propertyLayout'
import { t } from '../../../i18n'
import { openExternal } from '../../../utils/links'
import { fileSrc } from '@shared/fileSrc'

// Font Awesome names WE's property icons use, drawn with the closest lucide icon; others are left out
const ICONS: Record<string, LucideIcon> = {
  'fa-info': Info,
  'fa-info-circle': Info,
  'fa-circle-info': Info,
  'fa-exclamation-triangle': AlertTriangle,
  'fa-triangle-exclamation': AlertTriangle,
  'fa-exclamation-circle': AlertTriangle,
  'fa-circle-exclamation': AlertTriangle,
  'fa-check': CheckCircle2,
  'fa-check-circle': CheckCircle2,
  'fa-circle-check': CheckCircle2,
  'fa-times': X,
  'fa-xmark': X,
  'fa-times-circle': XCircle,
  'fa-circle-xmark': XCircle,
  'fa-question': CircleHelp,
  'fa-question-circle': CircleHelp,
  'fa-circle-question': CircleHelp,
  'fa-link': Link,
  'fa-star': Star,
  'fa-heart': Heart,
  'fa-image': ImageIcon,
  'fa-cog': Settings,
  'fa-gear': Settings,
  'fa-music': Music,
  'fa-clock': Clock
}

const ALERT_CLASSES = {
  info: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  success: 'border-green-500/40 bg-green-500/10 text-green-300',
  warning: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  danger: 'border-red-500/40 bg-red-500/10 text-red-300'
} as const

const TAG = /<(\/?)(strong|em|s|a)(?: data-user-property-url="([^"]*)")?>|<br>/g

/** propertyLabelHtml's output (escaped text plus strong / em / s / br / links) as React elements */
function labelNodes(html: string): ReactNode[] {
  const root: ReactNode[] = []
  const stack: { tag: string; url?: string; children: ReactNode[] }[] = []
  const current = (): ReactNode[] => stack.at(-1)?.children ?? root
  let last = 0
  let key = 0

  const close = (): void => {
    const node = stack.pop()
    if (!node) return
    const props: Record<string, unknown> = { key: key++ }
    if (node.tag === 'a') {
      const url = node.url!
      Object.assign(props, {
        href: url,
        className: 'text-accent-300 underline hover:text-accent-200',
        onClick: (event: { preventDefault: () => void }) => {
          event.preventDefault()
          openExternal(url)
        }
      })
    }
    current().push(createElement(node.tag, props, ...node.children))
  }

  for (const match of html.matchAll(TAG)) {
    if (match.index > last) current().push(unescapeHtml(html.slice(last, match.index)))
    last = match.index + match[0].length
    if (match[0] === '<br>') current().push(createElement('br', { key: key++ }))
    else if (match[1]) close()
    else stack.push({ tag: match[2], url: match[3] ? unescapeHtml(match[3]) : undefined, children: [] })
  }
  if (last < html.length) current().push(unescapeHtml(html.slice(last)))
  while (stack.length > 0) close()
  return root
}

function Icon({ name }: { name?: string }) {
  const icon = name ? ICONS[name] : undefined
  return icon ? createElement(icon, { size: 12, className: 'mr-1 inline shrink-0 align-[-2px]' }) : null
}

export function PropertyLayoutRow({ property }: { property: LweProperty }) {
  const layout = property.layout
  if (!layout) return null
  const label = layout.html ? labelNodes(layout.html) : null

  if (property.type === 'divider') {
    return (
      <div className="px-1.5 pb-0.5 pt-2">
        {label && <div className="mb-1 text-xs font-medium text-gray-400">{label}</div>}
        <hr className="border-fg/10" />
      </div>
    )
  }

  if (property.type === 'image') {
    if (!layout.imagePath) return null
    const picture = (
      <img
        src={fileSrc(layout.imagePath)}
        alt=""
        draggable={false}
        className={clsx('rounded', layout.fit ? 'w-full object-contain' : 'max-w-full')}
      />
    )
    return (
      <div className="px-1.5 py-1">
        {layout.url ? (
          <button type="button" title={layout.url} onClick={() => { openExternal(layout.url!) }} className="block w-full">
            {picture}
          </button>
        ) : (
          picture
        )}
      </div>
    )
  }

  const content = (
    <>
      <Icon name={layout.icon} />
      {label}
    </>
  )

  if (property.type === 'quickeffect') {
    // WE's editor generates the effect's textures and rebuilds the project when this flips, so it is shown as it is
    return (
      <label className="flex items-center gap-2 px-1.5 py-1 text-xs text-gray-400" title={t('properties.quickEffectHint')}>
        <input type="checkbox" checked={property.value === 'true'} disabled readOnly className="accent-accent-500" />
        <span className="min-w-0 break-words">
          {content}
        </span>
      </label>
    )
  }

  if (property.type === 'button') {
    // WE's own buttons only act for its Quick Effects editor entry, a wallpaper's button does nothing there either
    return (
      <div className="px-1.5 py-1">
        <div className="w-full rounded border border-fg/10 bg-fg/5 px-2 py-1 text-center text-xs text-gray-300">
          {content}
        </div>
      </div>
    )
  }

  return (
    <div
      className={clsx(
        'mx-1.5 my-0.5 break-words text-xs leading-relaxed',
        layout.alertType ? ['rounded border px-2 py-1.5', ALERT_CLASSES[layout.alertType]] : 'px-0 py-0.5 text-gray-400'
      )}
    >
      {content}
    </div>
  )
}
