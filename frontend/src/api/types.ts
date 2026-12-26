export type ProcessingStatus = 'received' | 'sourcing' | 'partial_offer' | 'offer_ready'
export type PaymentStatus = 'not_billed' | 'unpaid' | 'partial' | 'paid'
export type ItemStatus = 'matched' | 'pending'

export interface Payer {
  name: string
  inn: string
  kpp: string
  address: string
  email: string
  isFictional: boolean
  note: string
}

export interface Invoice {
  number: string
  amountKopecks: number
  paidKopecks: number
  dueKopecks: number
  isFinal: boolean
  isTraining: boolean
  note: string
  filename: string
  downloadUrl: string
}

export interface PaymentBlock {
  status: PaymentStatus
  invoice: Invoice | null
}

export interface ProcessingBlock {
  status: ProcessingStatus
  matchedCount: number
  totalCount: number
  pendingCount: number
}

export interface OrderItem {
  id: number
  status: ItemStatus
  clientName: string
  supplierName: string | null
  supplierSku: string | null
  quantity: number
  unit: string
  unitPriceKopecks: number | null
  lineTotalKopecks: number | null
  shippingEta: string | null
}

export interface Totals {
  evaluatedKopecks: number
  matchedCount: number
  totalCount: number
  pendingCount: number
  isFinal: boolean
  mayChange: boolean
}

export interface OrderDemoMeta {
  stateId: string
  isDefault: boolean
  isDemo: boolean
}

export interface OrderResponse {
  number: string
  currency: string
  isTraining: boolean
  payer: Payer
  processing: ProcessingBlock
  payment: PaymentBlock
  items: OrderItem[]
  totals: Totals
  demo: OrderDemoMeta
}

export interface DemoStateSummary {
  id: string
  title: string
  description: string
  processingStatus: ProcessingStatus
  paymentStatus: PaymentStatus
  matchedCount: number
  totalCount: number
  hasInvoice: boolean
  isDefault: boolean
}

export interface DemoStatesResponse {
  default: string
  states: DemoStateSummary[]
}

/** Public runtime configuration and feature flags from GET /api/config. */
export interface AppConfig {
  appName: string
  orderNumber: string
  demoMode: boolean
  defaultStateId: string
  repoUrl: string
  isTraining: boolean
}
