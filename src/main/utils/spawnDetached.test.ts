import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { describe, expect, it } from 'vitest'
import type { Readable } from 'stream'
import { spawnDetached } from './spawnDetached'

async function run(command: string, args: string[], extraPipes = 0): Promise<{ output: string; code: number | null; pid?: number }> {
  const child = spawnDetached(command, args, { stdio: ['ignore', 'pipe', 'ignore', ...Array<'pipe'>(extraPipes).fill('pipe')] })
  let output = ''
  child.stdout!.on('data', (chunk: Buffer) => { output += chunk.toString() })
  for (const extra of child.stdio.slice(3)) (extra as Readable).resume()
  const code = await new Promise<number | null>((resolve) => { child.on('close', resolve) })
  return { output: output.trim(), code, pid: child.pid }
}

describe('spawnDetached', () => {
  it('hands on nothing above stderr', async () => {
    const list = 'for fd in /proc/$$/fd/*; do [ -e "$fd" ] && echo "${fd##*/}"; done'
    // two digits as well, dash could not close those
    const { output } = await run('sh', ['-c', list], 12)
    expect(output.split('\n').map(Number).filter((fd) => fd > 2 && fd < 15)).toEqual([])
  })

  it('keeps the pid, the arguments and the exit code of the program', async () => {
    const { output, code, pid } = await run('sh', ['-c', 'echo "$$ $1"; exit 7', 'sh', 'a "b" $c'])
    expect(output).toBe(`${pid} a "b" $c`)
    expect(code).toBe(7)
  })

  it('leaves stdout and stderr to the program', async () => {
    const child = spawnDetached('sh', ['-c', 'echo out; echo err >&2'], { stdio: ['ignore', 'pipe', 'pipe', ...Array<'pipe'>(12).fill('pipe')] })
    const read = { out: '', err: '' }
    child.stdout!.on('data', (chunk: Buffer) => { read.out += chunk.toString() })
    child.stderr!.on('data', (chunk: Buffer) => { read.err += chunk.toString() })
    for (const extra of child.stdio.slice(3)) (extra as Readable).resume()
    await new Promise((resolve) => { child.on('close', resolve) })
    expect(read).toEqual({ out: 'out\n', err: 'err\n' })
  })

  it('does not read .bashrc for a program with a stdin pipe', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wem-spawn-'))
    fs.writeFileSync(path.join(home, '.bashrc'), 'export FROM_BASHRC=read\n')
    // started from the desktop there is no SHLVL, from a terminal bash would skip the file
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, SHLVL: undefined }
    try {
      const child = spawnDetached('sh', ['-c', 'echo "bashrc ${FROM_BASHRC:-skipped}"'], { stdio: ['pipe', 'pipe', 'ignore'], env })
      let output = ''
      child.stdout!.on('data', (chunk: Buffer) => { output += chunk.toString() })
      await new Promise((resolve) => { child.on('close', resolve) })
      expect(output).toBe('bashrc skipped\n')
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  it('ends with 127 when the program is missing', async () => {
    expect((await run('/no/such/program', [])).code).toBe(127)
  })
})
