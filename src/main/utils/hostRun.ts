import { execFileAsync } from './exec'
import { hostCommand } from './flatpak'

export async function runHost(cmd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<{ ok: boolean; output: string }> {
  const [file, fileArgs] = hostCommand(cmd, args, env ? { env } : {})
  try {
    const { stdout, stderr } = await execFileAsync(file, fileArgs, { timeout: 10000, ...(env ? { env: { ...process.env, ...env } } : {}) })
    return { ok: true, output: `${stdout}${stderr}`.trim() }
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string; message: string }
    return { ok: false, output: `${failed.stdout ?? ''}${failed.stderr ?? ''}`.trim() || failed.message }
  }
}
