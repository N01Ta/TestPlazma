import type { OrderResponse } from '../api/types'
import { pluralRu, positionsCount } from './plural'

/** "10 позиций · 9 подобрано · 1 ждёт подбора" */
export function getItemsSummary(order: OrderResponse): string {
  const { matchedCount: matched, pendingCount: pending, totalCount: total } = order.processing
  if (pending === 0) return `${positionsCount(total)} · все подобраны`
  const pendingPart = `${pending} ${pluralRu(pending, ['ждёт', 'ждут', 'ждут'])} подбора`
  if (matched === 0) return `${positionsCount(total)} · ${pendingPart}`
  const matchedPart = `${matched} ${pluralRu(matched, ['подобрана', 'подобраны', 'подобрано'])}`
  return `${positionsCount(total)} · ${matchedPart} · ${pendingPart}`
}
