import * as fs from 'fs'
import * as os from 'os'

/** Whether the process has a handler for the signal. True when /proc can't tell */
export function catchesSignal(pid: number, signal: NodeJS.Signals): boolean {
  let status: string
  try {
    status = fs.readFileSync(`/proc/${pid}/status`, 'utf8')
  } catch {
    return true
  }
  const mask = /^SigCgt:\s*([0-9a-f]+)/m.exec(status)?.[1]
  if (!mask) return true
  return (BigInt(`0x${mask}`) & (1n << BigInt(os.constants.signals[signal] - 1))) !== 0n
}
