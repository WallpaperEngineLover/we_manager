import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { BrowserWindow } from 'electron'
import { sendInstallProgress } from '../utils/notifyWindow'
import { LWE_RELEASE_REPO } from '@shared/constants'
import type { LweInstallProgress } from '@shared/types'
import { elevateCommand } from '../utils/elevate'
import { isFlatpak } from '../utils/flatpak'
import { downloadVerified, fetchReleaseByTag, type GithubAsset } from '../utils/github'
import { detectDistro } from './lwe-deps'
import { t } from '../i18n'
import { execFileAsync } from '../utils/exec'
import { lddMissing } from '../utils/ldd'
import { PACKAGE_MANAGERS, pacmanFileArgs } from '../utils/packageManager'

const LIBNODE_RELEASE_TAG = 'libnode-arch'
const LIBNODE_ASSET = /^libnode-.+-x86_64\.pkg\.tar\.zst$/
const SIMDJSON_OF_ASSET = /-simdjson(\d+)-x86_64\.pkg\.tar\.zst$/
const LIBNODE = '/usr/lib/libnode.so'

/** N of the installed /usr/lib/libsimdjson.so.N, the CI names each libnode build after it */
export function systemSimdjsonSoname(libDir = '/usr/lib'): number | undefined {
  let names: string[]
  try {
    names = fs.readdirSync(libDir)
  } catch {
    return undefined
  }
  const sonames = names.map(name => /^libsimdjson\.so\.(\d+)$/.exec(name)?.[1]).filter(n => n !== undefined).map(Number)
  return sonames.length ? Math.max(...sonames) : undefined
}

/** the build for the installed simdjson; with none installed the newest one, pacman -U pulls in the current simdjson */
export function pickLibnodeAsset(assets: GithubAsset[], simdjson: number | undefined): GithubAsset | undefined {
  const packages = assets.filter(a => LIBNODE_ASSET.test(a.name))
  const builds = packages.flatMap(a => {
    const soname = SIMDJSON_OF_ASSET.exec(a.name)?.[1]
    return soname ? [{ asset: a, simdjson: Number(soname) }] : []
  })
  if (simdjson !== undefined) return builds.find(b => b.simdjson === simdjson)?.asset
  if (builds.length) return builds.reduce((a, b) => (b.simdjson > a.simdjson ? b : a)).asset
  return packages[0]
}

/** missing, or installed but no longer loadable: an update bumped a library it links (simdjson, icu) */
export async function libnodeNeeded(libnode = LIBNODE): Promise<boolean> {
  if (isFlatpak() || detectDistro() !== 'arch') return false
  if (!fs.existsSync(libnode)) return true
  try {
    const { stdout } = await execFileAsync('ldd', [libnode], { encoding: 'utf8' })
    return lddMissing(stdout).length > 0
  } catch {
    return false
  }
}

export async function installLibnode(win: BrowserWindow): Promise<boolean> {
  const send = (progress: LweInstallProgress) => {
    sendInstallProgress(win, progress)
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'we-libnode-'))

  try {
    send({ stage: 'installing-deps', message: t('lwe.lookingUpLibnode'), percentage: 5 })
    const release = await fetchReleaseByTag(LWE_RELEASE_REPO, LIBNODE_RELEASE_TAG)
    const simdjson = systemSimdjsonSoname()
    const asset = release ? pickLibnodeAsset(release.assets, simdjson) : undefined
    if (!asset) {
      throw new Error(simdjson === undefined
        ? `The ${LIBNODE_RELEASE_TAG} release of ${LWE_RELEASE_REPO} has no libnode package.`
        : `The ${LIBNODE_RELEASE_TAG} release of ${LWE_RELEASE_REPO} has no libnode built for this system's simdjson (libsimdjson.so.${simdjson}) yet. Try again later, or rebuild it from the AUR (paru -S --rebuild libnode, or the same with yay).`)
    }

    const file = path.join(dir, asset.name)
    await downloadVerified(asset, file, fraction => {
      send({
        stage: 'installing-deps',
        message: t('lwe.downloadingLibnode', { name: asset.name }),
        percentage: 10 + Math.round(fraction * 60)
      })
    })

    send({ stage: 'installing-deps', message: t('lwe.installingLibnode'), percentage: 75 })
    const elevate = elevateCommand()
    await execFileAsync(elevate, [PACKAGE_MANAGERS.arch.bin, ...pacmanFileArgs(file)], { timeout: 600_000 })

    send({ stage: 'done', message: t('lwe.libnodeInstalled'), percentage: 100 })
    return true
  } catch (err) {
    send({ stage: 'error', message: t('lwe.libnodeFailed', { error: (err as Error).message }), percentage: 0 })
    return false
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
