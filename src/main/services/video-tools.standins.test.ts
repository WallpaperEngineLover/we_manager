import * as fs from 'fs'
import * as path from 'path'
import { describe, expect, it } from 'vitest'
import { replaced } from '../../../tools/video-optimize-cli/stand-ins'

const root = path.resolve(__dirname, '../../..')

/** the local file an import points at (the repository's own sources only), without the extension */
function resolveLocal(from: string, source: string): string | null {
  const base = source.startsWith('@shared/')
    ? path.join(root, 'src/shared', source.slice('@shared/'.length))
    : source.startsWith('.')
      ? path.resolve(path.dirname(from), source)
      : null
  if (!base) return null
  for (const candidate of [`${base}.ts`, path.join(base, 'index.ts')]) {
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

function importsOf(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8')
  return [...text.matchAll(/(import|export)(\s+type)?\s[^'"]*?from\s+'([^']+)'|import\s+'([^']+)'/g)]
    .filter((m) => !m[2])
    .map((m) => m[3] ?? m[4])
}

describe('headless video tools', () => {
  it('has a stand-in for every module of the video tools that needs Electron', () => {
    const service = path.join(root, 'src/main/services/video-tools.service.ts')
    const stands = new Set(Object.keys(replaced).map((key) => path.join(root, `${key}.ts`)))
    const seen = new Set<string>()
    const needElectron: string[] = []
    const walk = (file: string): void => {
      if (seen.has(file)) return
      seen.add(file)
      for (const source of importsOf(file)) {
        if (source === 'electron') {
          needElectron.push(path.relative(root, file))
          continue
        }
        const local = resolveLocal(file, source)
        // a module that is replaced is not looked into, the stand-in is what gets bundled
        if (local && !stands.has(local)) walk(local)
      }
    }
    walk(service)
    // these only take `screen` and the window type from Electron, which the electron stand-in covers
    const covered = ['probe', 'optimize', 'quick', 'ffmpeg-download'].map((name) => `src/main/services/video-${name}.ts`)
    expect(needElectron.filter((f) => !covered.includes(f))).toEqual([])
  })

  it('names stand-ins and original modules that exist', () => {
    const missing: string[] = []
    for (const [key, stub] of Object.entries(replaced)) {
      if (!fs.existsSync(path.join(root, `${key}.ts`))) missing.push(`${key}.ts`)
      if (!fs.existsSync(path.join(root, 'tools/video-optimize-cli/stubs', stub))) missing.push(`stubs/${stub}`)
    }
    expect(missing).toEqual([])
    expect(fs.existsSync(path.join(root, 'tools/video-optimize-cli/stubs/electron.ts'))).toBe(true)
  })

  it('has stand-ins that offer what the service takes from the modules they replace', () => {
    const files = [
      'video-ffmpeg.ts',
      'video-encoders.ts',
      'video-probe.ts',
      'video-optimize.ts',
      'video-staged.ts',
      'video-quick.ts',
      'video-ffmpeg-download.ts'
    ].map((name) =>
      fs.readFileSync(path.join(root, 'src/main/services', name), 'utf8')
    )
    for (const [key, stub] of Object.entries(replaced)) {
      const module = `./${path.basename(key)}`
      const relative = key.startsWith('src/main/utils/') ? `../utils/${path.basename(key)}` : module
      for (const service of files) {
        const block = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*'${relative.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}'`).exec(service)
        if (!block) continue
        const names = block[1]
          .split(',')
          .map((name) => name.replace(/\btype\b/, '').trim())
          .filter(Boolean)
        const text = fs.readFileSync(path.join(root, 'tools/video-optimize-cli/stubs', stub), 'utf8')
        for (const name of names) {
          expect(new RegExp(`export (?:async )?(?:function|const|\\{[^}]*)\\s*${name}\\b|export \\{[^}]*\\b${name}\\b`).test(text), `${stub} exports ${name}`).toBe(true)
        }
      }
    }
  })
})
