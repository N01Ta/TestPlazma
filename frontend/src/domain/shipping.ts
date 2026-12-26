import type { OrderItem } from '../api/types'

export interface ShippingGroup {
  eta: string
  count: number
}

export interface ShippingSummary {
  groups: ShippingGroup[]
  pendingIds: number[]
}

/** Groups matched items by their exact shippingEta text, preserving source order. */
export function summarizeShipping(items: OrderItem[]): ShippingSummary {
  const groups: ShippingGroup[] = []
  const pendingIds: number[] = []
  for (const item of items) {
    if (item.status === 'pending') {
      pendingIds.push(item.id)
      continue
    }
    if (!item.shippingEta) continue
    const existing = groups.find((group) => group.eta === item.shippingEta)
    if (existing) existing.count += 1
    else groups.push({ eta: item.shippingEta, count: 1 })
  }
  return { groups, pendingIds }
}

/** "2-3 рабочих дня после оплаты" -> { main: "2-3 рабочих дня", tail: "после оплаты" } */
export function splitEta(eta: string): { main: string; tail: string | null } {
  const marker = ' после оплаты'
  const index = eta.indexOf(marker)
  if (index === -1) return { main: eta, tail: null }
  return { main: eta.slice(0, index), tail: eta.slice(index + 1) }
}

/** "за шт." from unit "шт." (keeps any unit readable). */
export function perUnitLabel(unit: string): string {
  return `за ${unit}`
}
