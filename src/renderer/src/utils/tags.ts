// Steam hands tags back in the case they were made in ("Audio Responsive" before, "Audio responsive" now)
export function hasTag(tags: string[], tag: string): boolean {
  const lower = tag.toLowerCase()
  return tags.some((candidate) => candidate.toLowerCase() === lower)
}
