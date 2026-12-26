import type { DemoStatesResponse, OrderResponse } from '../api/types'
import raw from './fixtures/orders.json'

export const STATE_IDS = [
  'received',
  'sourcing',
  'partial',
  'partial_paid',
  'ready',
  'topup',
  'paid',
] as const

export type StateId = (typeof STATE_IDS)[number]

export const demoStates = raw.demoStates as unknown as DemoStatesResponse
export const orders = raw.orders as unknown as Record<StateId, OrderResponse>

export function getOrder(stateId: StateId): OrderResponse {
  return orders[stateId]
}
