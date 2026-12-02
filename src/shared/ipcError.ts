 type IpcErrorCode = 'throttled' | 'steam-unavailable'

const ALL_CODES: readonly IpcErrorCode[] = ['throttled', 'steam-unavailable']

// Electron flattens a rejected handler to "Error invoking remote method '...': Error: <message>", so the token rides inside the message
const TOKEN = /\[\[we-error:([a-z,-]+)\]\] ?/

const THROTTLED_MESSAGE = /\b429\b|rate.?limit|too many|throttl|limit exceeded/i

export class CodedError extends Error {
  constructor(
    readonly code: IpcErrorCode,
    message = ''
  ) {
    super(message)
  }
}

// steamworks.js only reports plain strings, so what it says is all there is to classify
function codesOfMessage(message: string): IpcErrorCode[] {
  const codes: IpcErrorCode[] = []
  if (THROTTLED_MESSAGE.test(message)) codes.push('throttled')
  if (message.includes('Steam')) codes.push('steam-unavailable')
  return codes
}

export function withIpcErrorCode(err: unknown): Error {
  const error = err instanceof Error ? err : new Error(String(err))
  if (TOKEN.test(error.message)) return error
  const codes = err instanceof CodedError ? [err.code] : codesOfMessage(error.message)
  if (codes.length === 0) return error
  const coded = new Error(`[[we-error:${codes.join(',')}]] ${error.message}`)
  coded.stack = error.stack
  return coded
}

export function errorCodes(err: unknown): IpcErrorCode[] {
  const message = err instanceof Error ? err.message : String(err)
  const found = TOKEN.exec(message)?.[1].split(',') ?? []
  return ALL_CODES.filter((code) => found.includes(code))
}

export function hasErrorCode(err: unknown, code: IpcErrorCode): boolean {
  return errorCodes(err).includes(code)
}

export function errorText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).replace(TOKEN, '')
}

export function ipcMessage(err: unknown): string {
  return errorText(err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
}
