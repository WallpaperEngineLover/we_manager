import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IpcChannels } from '@shared/ipc-channels'
import { errorCodes } from '@shared/ipcError'

type Handler = (...args: unknown[]) => Promise<unknown>
const handlers = new Map<string, Handler>()
const svc = vi.hoisted(() => ({
  query: vi.fn<(params: unknown) => Promise<unknown>>(),
  item: vi.fn<(id: string) => Promise<unknown>>(),
  byCreator: vi.fn<(id: string, params?: unknown) => Promise<unknown>>()
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (c: string, fn: Handler) => handlers.set(c, fn) },
  dialog: {},
  BrowserWindow: {}
}))
vi.mock('../services/workshop.service', () => ({
  queryWorkshop: svc.query,
  getWorkshopItem: svc.item,
  queryWorkshopByCreator: svc.byCreator
}))
vi.mock('../services/workshop-uploads.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../services/workshop-publish.service', async () => (await import('../test-utils/autoMock')).auto())
vi.mock('../i18n', () => ({ t: (key: string) => key }))

const { registerWorkshopHandlers } = await import('./workshop.handlers')

beforeEach(() => {
  vi.clearAllMocks()
  handlers.clear()
  registerWorkshopHandlers()
})

describe('workshop query handlers', () => {
  it('pass results through', async () => {
    svc.query.mockResolvedValue({ items: [] })
    await expect(handlers.get(IpcChannels.WORKSHOP_QUERY)!({}, { page: 2 })).resolves.toEqual({ items: [] })
    expect(svc.query).toHaveBeenCalledWith({ page: 2 })
  })

  it('mark a throttled Steam answer so the window can tell', async () => {
    svc.item.mockRejectedValue(new Error('HTTP 429'))
    const err = await handlers.get(IpcChannels.WORKSHOP_GET_ITEM)!({}, '12').catch((e: unknown) => e)
    expect(errorCodes(err)).toEqual(['throttled'])
  })

  it('mark an unreachable Steam and leave other failures alone', async () => {
    svc.byCreator.mockRejectedValueOnce(new Error('Steam not running'))
    const down = await handlers.get(IpcChannels.WORKSHOP_QUERY_BY_CREATOR)!({}, '7', undefined).catch((e: unknown) => e)
    expect(errorCodes(down)).toEqual(['steam-unavailable'])
    svc.query.mockRejectedValueOnce(new Error('disk full'))
    const other = await handlers.get(IpcChannels.WORKSHOP_QUERY)!({}, {}).catch((e: unknown) => e)
    expect(errorCodes(other)).toEqual([])
  })
})
