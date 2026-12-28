export type JsonRecord = Record<string, unknown>

export const asRecord = (v: unknown): JsonRecord | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as JsonRecord) : null)
export const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
export const asRecords = (v: unknown): JsonRecord[] => asList(v).map(asRecord).filter((r) => r !== null)
export const asNumber = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
export const asText = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)

/** project.json, scenes and models as the editors write them: a BOM and trailing commas happen, the engine reads both */
export function parseProjectText(raw: string): JsonRecord | null {
  const text = raw.replace(/^\uFEFF/, '')
  for (const candidate of [text, text.replace(/,(\s*[}\]])/g, '$1')]) {
    try {
      const parsed = asRecord(JSON.parse(candidate))
      if (parsed) return parsed
    } catch {
    }
  }
  return null
}
