export function findAndMutate<T extends { id: string }>(
  items: T[],
  id: string,
  mutate: (item: T) => void | false
): T | null {
  const item = items.find((i) => i.id === id)
  if (!item) return null
  if (mutate(item) === false) return null
  return item
}

export function upsertById<T extends { id: string }>(items: readonly T[], saved: T): T[] {
  return items.some((i) => i.id === saved.id) ? items.map((i) => (i.id === saved.id ? saved : i)) : [...items, saved]
}

export function keepNewest(kept: string[], lines: string[], max: number): void {
  kept.push(...lines)
  if (kept.length > max) kept.splice(0, kept.length - max)
}
