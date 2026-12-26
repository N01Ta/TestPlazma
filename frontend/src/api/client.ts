import type { AppConfig, DemoStatesResponse, OrderResponse } from './types'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

interface ErrorBody {
  detail?: {
    code?: string
    message?: string
  }
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      signal,
      headers: { Accept: 'application/json' },
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError(0, 'network_error', 'Не удалось связаться с сервером')
  }

  if (!response.ok) {
    let code = 'request_failed'
    let message = 'Не удалось загрузить данные'
    try {
      const body = (await response.json()) as ErrorBody
      if (body.detail?.code) code = body.detail.code
      if (body.detail?.message) message = body.detail.message
    } catch {
      // Non-JSON error body: keep the generic message.
    }
    throw new ApiError(response.status, code, message)
  }

  return (await response.json()) as T
}

export function fetchAppConfig(signal?: AbortSignal): Promise<AppConfig> {
  return getJson<AppConfig>('/api/config', signal)
}

export function fetchDemoStates(signal?: AbortSignal): Promise<DemoStatesResponse> {
  return getJson<DemoStatesResponse>('/api/demo/states', signal)
}

export function fetchOrder(
  number: string,
  stateId: string | undefined,
  signal?: AbortSignal,
): Promise<OrderResponse> {
  const query = stateId ? `?state=${encodeURIComponent(stateId)}` : ''
  return getJson<OrderResponse>(`/api/orders/${encodeURIComponent(number)}${query}`, signal)
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
