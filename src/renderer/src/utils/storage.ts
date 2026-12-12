// localStorage throws when it is full or disabled; a value that cannot be kept only lasts until the next start
export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // the value still applies for this run
  }
}
