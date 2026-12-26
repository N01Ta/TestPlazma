const NBSP = '\u00A0'
const groupFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

/**
 * Formats integer kopecks as a Russian ruble amount, e.g. 13178600 -> "131 786,00 ₽".
 * All separators are non-breaking spaces so an amount never wraps in the middle.
 */
export function formatKopecks(kopecks: number): string {
  if (!Number.isInteger(kopecks)) {
    throw new RangeError(`Kopecks must be an integer, got ${kopecks}`)
  }
  const sign = kopecks < 0 ? '−' : ''
  const absolute = Math.abs(kopecks)
  const rubles = Math.floor(absolute / 100)
  const rest = absolute % 100
  const grouped = groupFormatter.format(rubles).replace(/[\s\u00A0\u202F]/g, NBSP)
  return `${sign}${grouped},${String(rest).padStart(2, '0')}${NBSP}₽`
}
