import { setTimeout as sleep } from 'timers/promises'

export async function forEachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) await fn(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

/**
 * Runs the jobs one after another, a failed job does not stop the ones behind it.
 * `gapMs` is a pause after every job, for services that drop overlapping calls
 */
export function serialQueue(gapMs = 0): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve()
  return (job) => {
    const result = tail.then(job)
    tail = result.then(
      () => (gapMs > 0 ? sleep(gapMs) : undefined),
      () => (gapMs > 0 ? sleep(gapMs) : undefined)
    )
    return result
  }
}
