import { spawn } from 'child_process'
import { once } from 'events'
import path from 'path'
import { expect, it } from 'vitest'

const script = (guard: boolean): string => `
  import { ignoreClosedOutput } from ${JSON.stringify(path.join(__dirname, 'closedOutput.ts'))}
  ${guard ? 'ignoreClosedOutput()' : ''}
  let lines = 0
  const timer = setInterval(() => {
    console.log('line', ++lines)
    console.error('line', lines)
    if (lines === 20) clearInterval(timer)
  }, 5)
`

async function exitCodeWithClosedOutput(guard: boolean): Promise<number | null> {
  const child = spawn(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script(guard)], {
    stdio: ['ignore', 'pipe', 'pipe']
  })
  child.stdout.destroy()
  child.stderr.destroy()
  const [code] = (await once(child, 'exit')) as [number | null]
  return code
}

it('goes on logging after the other end of the output was closed', async () => {
  expect(await exitCodeWithClosedOutput(true)).toBe(0)
})

it('would end the app without it', async () => {
  expect(await exitCodeWithClosedOutput(false)).not.toBe(0)
})
