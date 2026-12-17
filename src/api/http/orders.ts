import type { Order, OrdersPort, OrderItem, OrderItemInput } from '../../domain/orders'
import type { HttpClient } from './client'
import { page, type PageDto } from './mappers'

type OrderDto = Omit<Order, 'items'> & {
  items: (Omit<OrderItem, 'skuId' | 'productId'> & { skuId: number; productId: number })[]
}
const order = (dto: OrderDto): Order => ({
  ...dto,
  items: dto.items.map(item => ({ ...item, skuId: String(item.skuId), productId: String(item.productId) })),
})
const itemBody = (items: OrderItemInput[]) => items.map(item => ({ ...item, skuId: Number(item.skuId) }))

const ORDERS = '/commercecore/v1/orders'
const path = (number: string) => `${ORDERS}/${encodeURIComponent(number)}`
const timeoutMs = 15000

export function createOrders(request: HttpClient): OrdersPort {
  return {
    create: async ({ cartOrder, items }, key) => order(await request<OrderDto>(ORDERS, {
      timeoutMs,
      method: 'POST',
      headers: { 'X-Idempotency-Key': key },
      body: { cartOrder, items: itemBody(items) },
    })),
    list: async params => page(
      await request<PageDto<OrderDto>>(ORDERS, { query: { page: params?.page, size: params?.size } }),
      order,
    ),
    get: async number => order(await request<OrderDto>(path(number), { timeoutMs })),
    changeItems: async (number, items) => order(await request<OrderDto>(`${path(number)}/items`, {
      timeoutMs,
      method: 'PUT',
      body: { items: itemBody(items) },
    })),
    checkout: (number, amount) => request(`${path(number)}/checkout`, { timeoutMs, method: 'POST', body: { amount } }),
    approve: (number, { paymentKey, pgOrderId }) =>
      request(`${path(number)}/approval`, { timeoutMs, method: 'POST', body: { paymentKey, pgOrderId } }),
  }
}
