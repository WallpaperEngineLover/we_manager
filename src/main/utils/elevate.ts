import { execFileAsync } from './exec'
import { isCommandAvailable } from './platform'

// counts from the password prompt on, which can come up after a long download or build when nobody is looking
export const ELEVATED_TIMEOUT_MS = 60 * 60_000

export function runElevated(command: string[]): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(isCommandAvailable('pkexec') ? 'pkexec' : 'sudo', command, {
    timeout: ELEVATED_TIMEOUT_MS,
    maxBuffer: 10 * 1024 * 1024,
    encoding: 'utf8'
  })
}
