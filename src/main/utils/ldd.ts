export function lddMissing(stdout: string): string[] {
  const missing = new Set<string>()
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\S+) => not found/.exec(line)
    if (match) missing.add(match[1])
  }
  return [...missing]
}
