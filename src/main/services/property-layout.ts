import * as fs from 'fs'
import * as path from 'path'
import { asRecord } from '@shared/jsonValues'
import type { LweProperty } from '@shared/types'
import { interfaceStringsFile, readProjectLayout, withProjectLayout } from '@shared/propertyLayout'
import { presetBaseDir, readProjectJson } from '../utils/projectJson'
import { uiLanguage } from '../i18n'
import { findWeAssetsDir } from './lwe-binary'

const interfaceTables = new Map<string, Record<string, string>>()

async function readStrings(file: string): Promise<Record<string, string>> {
  const parsed = asRecord(JSON.parse(await fs.promises.readFile(file, 'utf8')))
  return Object.fromEntries(
    Object.entries(parsed ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )
}

/** WE's ui_<language>.json from its install's locale folder (next to the assets), English filling the gaps */
async function interfaceStrings(language: string): Promise<Record<string, string>> {
  const cached = interfaceTables.get(language)
  if (cached) return cached
  const assets = findWeAssetsDir()
  if (!assets) return {}
  const folder = path.join(path.dirname(assets), 'locale')
  try {
    const files = await fs.promises.readdir(folder)
    const english = interfaceStringsFile(files, 'en-us')
    const own = interfaceStringsFile(files, language)
    const wanted = [...new Set([english, own])].filter((name) => name !== undefined)
    const tables = await Promise.all(wanted.map((name) => readStrings(path.join(folder, name))))
    const table = Object.assign({}, ...tables) as Record<string, string>
    interfaceTables.set(language, table)
    return table
  } catch {
    // no locale folder yet, the keys stay as they are
    return {}
  }
}

/**
 * The engine's property list with WE 2.9's layout rows of the wallpaper's project.json put in, in WE's order. The
 * engine leaves the design-only types out (they hold nothing a scene reads); without a readable project.json the
 * list comes back as the engine gave it
 */
export async function withPropertyLayout(dir: string, properties: LweProperty[]): Promise<LweProperty[]> {
  const own = await readProjectJson(dir)
  // a preset has no file of its own, only values for the wallpaper it builds on
  const baseDir = own && !own.file ? presetBaseDir(dir, own) : null
  const source = baseDir || dir
  const project = baseDir ? await readProjectJson(baseDir) : own
  if (!project) return properties

  const language = uiLanguage()
  const layout = readProjectLayout(
    project as Record<string, unknown>,
    language,
    (relative) => path.join(source, ...relative.split('/')),
    await interfaceStrings(language)
  )
  return withProjectLayout(properties, layout)
}
