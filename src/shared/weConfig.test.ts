import { describe, expect, it } from 'vitest'
import { newWeConfig, readWeFolders, weWorkshopDirectory, workshopFolderInsteadOfInstall } from './weConfig'

describe('readWeFolders', () => {
  const folder = (title: string, keys: string[], subfolders: unknown[] = []) => ({
    title,
    items: Object.fromEntries(keys.map((k) => [k, true])),
    subfolders
  })
  const profile = (...folders: unknown[]) => ({ general: { browser: { folders } } })

  it('gives a wallpaper the folder of the profile that sorted the most', () => {
    const merged = readWeFolders({
      small: profile(folder('A', ['9'], [folder('Sub', ['4'])])),
      big: profile(folder('A', ['1', '2', '3']), folder('B', ['9', '4']))
    })
    const ids = (f: { items: { wallpaperId?: string }[] }) => f.items.map((i) => i.wallpaperId)
    expect(merged.map((f) => [f.title, ids(f)])).toEqual([['A', ['1', '2', '3']], ['B', ['4', '9']]])
    expect(merged[0].subfolders.map((f) => [f.title, ids(f)])).toEqual([['Sub', []]])
  })
})

describe('weWorkshopDirectory', () => {
  it('takes the workshop folder from the config', () => {
    expect(weWorkshopDirectory({ '?installdirectory': 'S:\\steamapps\\common\\wallpaper_engine' })).toBe('S:/steamapps/workshop/content/431960')
    expect(weWorkshopDirectory({ a: { general: { playlists: [{ items: ['/mnt/x/steamapps/workshop/content/431960/5/a.mp4'] }] } } })).toBe(
      '/mnt/x/steamapps/workshop/content/431960'
    )
    expect(weWorkshopDirectory(newWeConfig())).toBeNull()
  })
})

describe('workshopFolderInsteadOfInstall', () => {
  it('points the install folder at the workshop folder next to it', () => {
    expect(workshopFolderInsteadOfInstall('/media/a/Moar Stuff/SteamLibrary/steamapps/common/wallpaper_engine')).toBe(
      '/media/a/Moar Stuff/SteamLibrary/steamapps/workshop/content/431960'
    )
    expect(workshopFolderInsteadOfInstall(' /s/steamapps/common/Wallpaper_Engine/ ')).toBe('/s/steamapps/workshop/content/431960')
  })

  it('leaves other folders alone', () => {
    expect(workshopFolderInsteadOfInstall('/s/steamapps/workshop/content/431960')).toBeNull()
    expect(workshopFolderInsteadOfInstall('/s/steamapps/common/wallpaper_engine/projects/myprojects')).toBeNull()
    expect(workshopFolderInsteadOfInstall('')).toBeNull()
  })
})
