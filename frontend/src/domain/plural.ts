export type PluralForms = readonly [one: string, few: string, many: string]

export function pluralRu(count: number, forms: PluralForms): string {
  const n = Math.abs(Math.trunc(count))
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return forms[0]
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1]
  return forms[2]
}

export const POSITION_FORMS: PluralForms = ['позиция', 'позиции', 'позиций']

export function positionsCount(count: number): string {
  return `${count} ${pluralRu(count, POSITION_FORMS)}`
}

/** [1, 2, 3, 5, 6, 10] -> "1–3, 5, 6, 10" */
export function formatIdRanges(ids: number[]): string {
  if (ids.length === 0) return ''
  const sorted = [...new Set(ids)].sort((a, b) => a - b)
  const parts: string[] = []
  let start = sorted[0]
  let prev = sorted[0]
  for (let i = 1; i <= sorted.length; i += 1) {
    const current = sorted[i]
    if (current === prev + 1) {
      prev = current
      continue
    }
    parts.push(start === prev ? String(start) : start + 1 === prev ? `${start}, ${prev}` : `${start}–${prev}`)
    start = current
    prev = current
  }
  return parts.join(', ')
}
