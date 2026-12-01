export const LWE_PROCESS_PATTERN = '^((/[^ ]*/)?(ba|da)?sh )?(/[^ ]*/)?linux-wallpaperengine(\\.bin)?( |$)'

const LWE_PROCESS_REGEXP = new RegExp(LWE_PROCESS_PATTERN)

export function isLweCommandLine(cmdline: string): boolean {
  return LWE_PROCESS_REGEXP.test(cmdline.replace(/\0+$/, '').replace(/\0/g, ' '))
}
