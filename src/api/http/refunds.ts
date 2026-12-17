import type { RefundsPort } from '../../domain/refunds'
import type { HttpClient } from './client'

export function createRefunds(request: HttpClient): RefundsPort {
  const path = (number: string) => `/commercecore/v1/orders/${encodeURIComponent(number)}/refunds`
  return {
    request: (number, items, key) =>
      request(path(number), { method: 'POST', headers: { 'X-Idempotency-Key': key }, body: { items } }),
    list: number => request(path(number)),
  }
}
