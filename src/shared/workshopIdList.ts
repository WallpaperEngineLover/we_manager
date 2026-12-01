export interface WorkshopIdList {
  ids: string[]
  ignored: number
}

const ID = /^\d{5,20}$/
const ITEM_URL = /[?&]id=(\d{5,20})(?:$|[&#])/

export function parseWorkshopIdList(text: string): WorkshopIdList {
  const ids = new Set<string>()
  let ignored = 0
  for (const token of text.split(/[\s,;]+/)) {
    if (!token) continue
    const id = ID.test(token) ? token : ITEM_URL.exec(token)?.[1]
    if (id) ids.add(id)
    else ignored++
  }
  return { ids: [...ids], ignored }
}
