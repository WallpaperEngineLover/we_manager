export type JsonRecord = Record<string, unknown>

export const asRecord = (v: unknown): JsonRecord | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as JsonRecord) : null)
export const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const asRecords = (v: unknown): JsonRecord[] => asList(v).map(asRecord).filter((r) => r !== null)
export const asNumber = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
export const asText = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
