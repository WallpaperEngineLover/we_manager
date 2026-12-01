import { isCommandAvailable } from './platform'

export function elevateCommand(): 'pkexec' | 'sudo' {
  return isCommandAvailable('pkexec') ? 'pkexec' : 'sudo'
}
