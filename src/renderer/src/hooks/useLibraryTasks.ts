import { ipcMessage } from '@shared/ipcError'
import { createStore } from './externalStore'

export type LibraryTask = 'scan-library' | 'backup-selection' | 'scan-backups' | 'check-unavailable' | 'backup-unavailable' | 'verify-files'

interface TaskState {
  running: ReadonlySet<LibraryTask>
  status: string | null
}

const store = createStore<TaskState>({ running: new Set(), status: null })
const update = store.update

export function setLibraryTaskStatus(status: string | null) {
  update({ status })
}

export function clearFinishedLibraryTaskStatus() {
  if (store.get().running.size === 0) update({ status: null })
}

/** Answers with what it leaves in the status line, null when that task is already running */
export async function runLibraryTask(task: LibraryTask, work: () => Promise<string>): Promise<string | null> {
  if (store.get().running.has(task)) return null
  let status: string | null
  update({ running: new Set(store.get().running).add(task), status: null })
  try {
    status = (await work()) || null
  } catch (err) {
    status = ipcMessage(err)
  }
  const running = new Set(store.get().running)
  running.delete(task)
  update({ running, status })
  return status
}

export const useLibraryTasks = store.use
