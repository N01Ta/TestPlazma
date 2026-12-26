const NBSP = '\u00A0'
const groupFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

const CURRENCY_SYMBOLS: Record<string, string> = {
  RUB: '₽',
  USD: '$',
  EUR: '€',
}

/**
 * Formats integer kopecks as a Russian amount, e.g. (13178600, 'RUB') -> "131 786,00 ₽".
 * All separators are non-breaking spaces so an amount never wraps in the middle.
 * Unknown currency codes are printed as-is instead of being silently labelled as rubles.
 */
export function formatKopecks(kopecks: number, currency = 'RUB'): string {
  if (!Number.isInteger(kopecks)) {
    throw new RangeError(`Kopecks must be an integer, got ${kopecks}`)
  }
  const sign = kopecks < 0 ? '−' : ''
  const absolute = Math.abs(kopecks)
  const rubles = Math.floor(absolute / 100)
  const rest = absolute % 100
  const grouped = groupFormatter.format(rubles).replace(/[\s\u00A0\u202F]/g, NBSP)
  const symbol = CURRENCY_SYMBOLS[currency.toUpperCase()] ?? currency.toUpperCase()
  return `${sign}${grouped},${String(rest).padStart(2, '0')}${NBSP}${symbol}`
}
