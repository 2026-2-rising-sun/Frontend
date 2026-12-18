import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import { itemRefund, type Refund } from '../src/domain/refunds'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5379' } } })
test('환불 신청은 주문 품목과 수량을 멱등키와 함께 보내고 환불 내역을 그대로 읽는다', async () => {
  const calls: { path: string; method?: string; key: string | null; body: unknown }[] = []
  const receipt = { requestId: 51, status: 'PENDING', amount: 9000 }
  globalThis.fetch = async (url, options) => {
    calls.push({ path: new URL(String(url)).pathname, method: options?.method, key: new Headers(options?.headers).get('X-Idempotency-Key'), body: options?.body && JSON.parse(String(options.body)) })
    return Response.json({ success: true, data: options?.method === 'POST' ? receipt : [], error: null })
  }
  const { refunds } = createHttpApi('/api')
  assert.deepEqual(await refunds.request('PG-1', [{ orderItemId: 71, quantity: 1 }], 'refund-key'), receipt)
  assert.deepEqual(await refunds.list('PG-1'), [])
  const path = '/api/commercecore/v1/orders/PG-1/refunds'
  assert.deepEqual(calls[0], { path, method: 'POST', key: 'refund-key', body: { items: [{ orderItemId: 71, quantity: 1 }] } })
  assert.equal(calls[1].path, path)
})
test('환불 목록의 배송비 환불액을 그대로 읽는다', async () => {
  globalThis.fetch = async () => Response.json({ success: true, data: [{ requestId: 1, status: 'SUCCEEDED', amount: 13000, shippingAmount: 3000, requestedAt: '', completedAt: null, items: [] }], error: null })
  assert.equal((await createHttpApi('/api').refunds.list('PG-1'))[0].shippingAmount, 3000)
})
test('품목의 환불은 처리 중인 것을 먼저, 없으면 가장 최근 것을 고른다', () => {
  const refund = (requestId: number, status: Refund['status'], orderItemId = 71): Refund =>
    ({ requestId, status, amount: 1, requestedAt: '', completedAt: null, items: [{ orderItemId, quantity: 1, amount: 1 }] })
  assert.equal(itemRefund([refund(3, 'FAILED'), refund(2, 'PENDING'), refund(1, 'SUCCEEDED')], 71)?.requestId, 2)
  assert.equal(itemRefund([refund(3, 'FAILED'), refund(1, 'SUCCEEDED')], 71)?.requestId, 3)
  assert.equal(itemRefund([refund(3, 'FAILED', 72)], 71), undefined)
  assert.equal(itemRefund(undefined, 71), undefined)
})
