import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const exec = vi.hoisted(() => ({ execFileAsync: vi.fn<(file: string, args: string[], options?: object) => Promise<{ stdout: string }>>() }))

vi.mock('./lwe-deps', () => ({ detectDistro: () => 'arch' }))
vi.mock('../i18n', () => ({ t: (key: string) => key }))
vi.mock('../utils/flatpak', () => ({ isFlatpak: () => false }))
vi.mock('../utils/exec', () => exec)

import { libnodeNeeded, pickLibnodeAsset, systemSimdjsonSoname } from './lwe-libnode.service'

const asset = (name: string) => ({ name, browser_download_url: `https://example.invalid/${name}`, size: 1 })
const old = asset('libnode-26.2.0-1-x86_64.pkg.tar.zst')
const s37 = asset('libnode-26.2.0-1-simdjson37-x86_64.pkg.tar.zst')
const s39 = asset('libnode-26.2.0-1-simdjson39-x86_64.pkg.tar.zst')

describe('pickLibnodeAsset', () => {
  it('takes the build for the installed simdjson', () => {
    expect(pickLibnodeAsset([old, s37, s39], 39)).toBe(s39)
    expect(pickLibnodeAsset([old, s39, s37], 37)).toBe(s37)
  })

  it('takes nothing when no build matches the installed simdjson', () => {
    expect(pickLibnodeAsset([old, s37], 39)).toBeUndefined()
  })

  it('takes the newest build without simdjson installed, an unnamed one only as the last resort', () => {
    expect(pickLibnodeAsset([old, s39, s37], undefined)).toBe(s39)
    expect(pickLibnodeAsset([asset('notes.txt'), old], undefined)).toBe(old)
  })

  it('ignores signatures and other packages', () => {
    expect(pickLibnodeAsset([asset(`${s39.name}.sig`), asset('nodejs-26-1-x86_64.pkg.tar.zst')], undefined)).toBeUndefined()
  })
})

describe('systemSimdjsonSoname', () => {
  let dir: string | undefined
  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  })

  it('reads N of libsimdjson.so.N', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simdjson-'))
    for (const name of ['libsimdjson.so', 'libsimdjson.so.39', 'libsimdjson.so.39.0.0', 'libsimdjsonx.so.40']) {
      fs.writeFileSync(path.join(dir, name), '')
    }
    expect(systemSimdjsonSoname(dir)).toBe(39)
  })

  it('is undefined without simdjson or the folder', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simdjson-'))
    expect(systemSimdjsonSoname(dir)).toBeUndefined()
    expect(systemSimdjsonSoname(path.join(dir, 'gone'))).toBeUndefined()
  })
})

describe('libnodeNeeded', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'libnode-'))
  const libnode = path.join(dir, 'libnode.so')
  fs.writeFileSync(libnode, '')
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
  afterEach(() => exec.execFileAsync.mockReset())

  it('is needed when libnode is missing', async () => {
    expect(await libnodeNeeded(path.join(dir, 'gone.so'))).toBe(true)
    expect(exec.execFileAsync).not.toHaveBeenCalled()
  })

  it('is needed when an installed libnode lost a library', async () => {
    exec.execFileAsync.mockResolvedValue({ stdout: '\tlibsimdjson.so.37 => not found\n\tlibc.so.6 => /usr/lib/libc.so.6 (0x1)\n' })
    expect(await libnodeNeeded(libnode)).toBe(true)
    expect(exec.execFileAsync).toHaveBeenCalledWith('ldd', [libnode], expect.anything())
  })

  it('is not needed when libnode loads or ldd fails', async () => {
    exec.execFileAsync.mockResolvedValue({ stdout: '\tlibsimdjson.so.39 => /usr/lib/libsimdjson.so.39 (0x1)\n' })
    expect(await libnodeNeeded(libnode)).toBe(false)
    exec.execFileAsync.mockRejectedValue(new Error('ldd failed'))
    expect(await libnodeNeeded(libnode)).toBe(false)
  })
})
