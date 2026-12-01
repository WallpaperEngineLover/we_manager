import type { WallpaperFolder } from './types'

type FolderNode = Pick<WallpaperFolder, 'id' | 'title' | 'parentId'>

export function childFolders<T extends FolderNode>(folders: T[], parentId: string | null): T[] {
  return folders.filter((f) => (f.parentId ?? null) === parentId)
}

function chainOf(byId: Map<string, FolderNode>, id: string): FolderNode[] {
  const chain: FolderNode[] = []
  let current = byId.get(id)
  while (current && !chain.includes(current)) {
    chain.unshift(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return chain
}

const byIdOf = (folders: FolderNode[]): Map<string, FolderNode> => new Map(folders.map((f) => [f.id, f]))

export function folderChain(folders: FolderNode[], id: string): string[] {
  return chainOf(byIdOf(folders), id).map((f) => f.id)
}

export function folderPathLabels(folders: FolderNode[]): Map<string, string> {
  const byId = byIdOf(folders)
  return new Map(folders.map((f) => [f.id, chainOf(byId, f.id).map((part) => part.title).join(' / ')]))
}
