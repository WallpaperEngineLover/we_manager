import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

let tmp = ''
let steamUp = true
let clientUp = false
let identity = 'wallpaper-engine'
let subscribed: string[] = []
const titles = new Map<string, string>([['222', 'Rain']])

vi.mock('./config.service', () => ({ getSteamIdentity: () => identity }))
vi.mock('./steam.service', () => ({
  isSteamRunning: () => steamUp,
  isSteamClientRunning: () => clientUp,
  getSubscribedItems: async () => subscribed
}))
vi.mock('./library.service', () => ({ getWallpaper: (id: string) => (titles.has(id) ? { title: titles.get(id) } : null) }))
vi.mock('../utils/paths', () => ({ getWorkshopPath: () => path.join(tmp, 'steamapps', 'workshop', 'content', '431960') }))

const service = await import('./workshop-acf.service')
const { listedItemIds } = await import('../utils/steamAcf')

function item(id: string): string {
  return `\t\t"${id}"\n\t\t{\n\t\t\t"manifest"\t\t"1"\n\t\t}\n`
}

function acfWith(ids: string[]): string {
  const body = ids.map(item).join('')
  return `"AppWorkshop"\n{\n\t"appid"\t\t"431960"\n\t"WorkshopItemsInstalled"\n\t{\n${body}\t}\n\t"WorkshopItemDetails"\n\t{\n${body}\t}\n}\n`
}

let acf = ''
let content = ''

function addFolder(id: string): void {
  fs.mkdirSync(path.join(content, id), { recursive: true })
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'we-acf-'))
  content = path.join(tmp, 'steamapps', 'workshop', 'content', '431960')
  acf = path.join(tmp, 'steamapps', 'workshop', 'appworkshop_431960.acf')
  fs.mkdirSync(content, { recursive: true })
  steamUp = true
  clientUp = false
  identity = 'wallpaper-engine'
  subscribed = ['111']
})

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('acfPathFor', () => {
  it('sits two levels above the content folder', () => {
    expect(service.acfPathFor('/lib/steamapps/workshop/content/431960')).toBe('/lib/steamapps/workshop/appworkshop_431960.acf')
  })

  it('gives nothing for a folder outside a Steam library', () => {
    expect(service.acfPathFor('/home/me/wallpapers')).toBeNull()
    expect(service.acfPathFor('/lib/steamapps/workshop/content/12345')).toBeNull()
  })
})

describe('checkStaleAcf', () => {
  it('lists unsubscribed entries without a folder', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222', '333', '444']))
    addFolder('111')
    addFolder('333')
    const report = await service.checkStaleAcf()
    expect(report.status).toBe('ok')
    expect(report.listed).toBe(4)
    expect(report.stale).toEqual([{ id: '222', title: 'Rain' }, { id: '444', title: null }])
  })

  it('keeps a subscribed item whose download is missing', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222']))
    const report = await service.checkStaleAcf()
    expect(report.stale.map((s) => s.id)).toEqual(['222'])
  })

  it('needs Steam, and its subscriptions', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222']))
    steamUp = false
    expect((await service.checkStaleAcf()).status).toBe('needsSteam')
    steamUp = true
    subscribed = []
    expect((await service.checkStaleAcf()).status).toBe('needsSteam')
  })

  it('reports a missing file, standalone mode and a broken file', async () => {
    expect((await service.checkStaleAcf()).status).toBe('noFile')
    identity = 'standalone'
    expect((await service.checkStaleAcf()).status).toBe('standalone')
    identity = 'wallpaper-engine'
    fs.writeFileSync(acf, '"AppWorkshop"\n{\n')
    expect((await service.checkStaleAcf()).status).toBe('error')
  })
})

describe('clearStaleAcf', () => {
  it('removes what the check found, keeps a backup, and leaves the others', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222', '333']))
    addFolder('111')
    await service.checkStaleAcf()
    const result = await service.clearStaleAcf()
    expect(result.status).toBe('done')
    expect(result.removed).toBe(2)
    expect(listedItemIds(fs.readFileSync(acf, 'utf8'))).toEqual(['111'])
    expect(fs.readFileSync(result.backup!, 'utf8')).toBe(acfWith(['111', '222', '333']))
    expect(fs.readdirSync(path.dirname(acf)).filter((n) => n.includes('-tmp'))).toEqual([])
  })

  it('does nothing without a check', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222']))
    expect((await service.clearStaleAcf()).status).toBe('nothing')
    expect(fs.readFileSync(acf, 'utf8')).toBe(acfWith(['111', '222']))
  })

  it('refuses while the Steam client runs', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222']))
    await service.checkStaleAcf()
    clientUp = true
    expect((await service.clearStaleAcf()).status).toBe('steamRunning')
    expect(fs.readFileSync(acf, 'utf8')).toBe(acfWith(['111', '222']))
    clientUp = false
    expect((await service.clearStaleAcf()).status).toBe('done')
  })

  it('keeps an entry whose folder came back since the check', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222', '333']))
    await service.checkStaleAcf()
    addFolder('222')
    const result = await service.clearStaleAcf()
    expect(result.removed).toBe(1)
    expect(listedItemIds(fs.readFileSync(acf, 'utf8')).sort()).toEqual(['111', '222'])
  })

  it('skips entries Steam already removed itself', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222']))
    await service.checkStaleAcf()
    fs.writeFileSync(acf, acfWith(['111']))
    expect((await service.clearStaleAcf()).status).toBe('nothing')
  })

  it('works once per check', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222']))
    await service.checkStaleAcf()
    await service.clearStaleAcf()
    expect((await service.clearStaleAcf()).status).toBe('nothing')
  })

  it('keeps only the newest backups', async () => {
    for (let i = 0; i < 5; i++) {
      fs.writeFileSync(`${acf}.we-manager-2026010${i}-000000.bak`, 'old')
    }
    fs.writeFileSync(acf, acfWith(['111', '222']))
    await service.checkStaleAcf()
    await service.clearStaleAcf()
    const backups = fs.readdirSync(path.dirname(acf)).filter((n) => n.endsWith('.bak'))
    expect(backups).toHaveLength(3)
  })

  it('reports a file that cannot be read and writes nothing', async () => {
    fs.writeFileSync(acf, acfWith(['111', '222']))
    await service.checkStaleAcf()
    fs.writeFileSync(acf, '"AppWorkshop"\n{\n')
    const result = await service.clearStaleAcf()
    expect(result.status).toBe('error')
    expect(fs.readFileSync(acf, 'utf8')).toBe('"AppWorkshop"\n{\n')
  })
})
