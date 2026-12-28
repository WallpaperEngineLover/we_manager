import fs from 'fs'
import path from 'path'
import type { DesktopApplication } from '@shared/types'
import { isFlatpak } from '../utils/flatpak'
import { isDirSync } from '../utils/fsutil'
import { applicationDirs, defaultDataHome } from '../utils/xdg'

function readDesktopEntry(file: string): Record<string, string> {
  const entry: Record<string, string> = {}
  let inEntry = false

  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('[')) {
      inEntry = line.trim() === '[Desktop Entry]'
      continue
    }
    const separator = line.indexOf('=')
    if (!inEntry || separator < 0 || line.slice(0, separator).includes('[')) continue
    const key = line.slice(0, separator).trim()
    if (!(key in entry)) entry[key] = line.slice(separator + 1).trim()
  }
  return entry
}

// the sandbox's own folders hold the runtime's entries, and the host's /usr is not in there; the engine reads the file too
const flatpakDirs = (): string[] => ['', 'flatpak/exports/share'].map((dir) => path.join(defaultDataHome(), dir, 'applications'))

function desktopFiles(dir: string, inside = ''): string[] {
  let names: string[]
  try {
    names = fs.readdirSync(path.join(dir, inside))
  } catch {
    return []
  }
  return names.flatMap((name) => {
    const relative = path.join(inside, name)
    if (name.endsWith('.desktop')) return [relative]
    return isDirSync(path.join(dir, relative)) ? desktopFiles(dir, relative) : []
  })
}

/**
 * Apps the user could pick as a wallpaper shortcut, the way a launcher menu lists them: an id earlier in the
 * XDG data dirs hides the same id further down, hidden and NoDisplay entries are left out.
 */
export function listDesktopApplications(): DesktopApplication[] {
  const seen = new Set<string>()
  const result: DesktopApplication[] = []

  for (const dir of isFlatpak() ? flatpakDirs() : applicationDirs()) {
    for (const relative of desktopFiles(dir)) {
      const id = relative.split(path.sep).join('-')
      if (seen.has(id)) continue
      seen.add(id)

      try {
        const entry = readDesktopEntry(path.join(dir, relative))
        if (entry.Type !== 'Application' || entry.NoDisplay === 'true' || entry.Hidden === 'true' || !entry.Name) continue
        result.push({ name: entry.Name, file: path.join(dir, relative) })
      } catch {
      }
    }
  }

  return result.sort((a, b) => a.name.localeCompare(b.name))
}
