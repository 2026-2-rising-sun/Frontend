import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import { requestIdentity } from '../src/features/commerce/checkoutRecovery'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
test('creation identity survives repeated calls and reload storage, changes with input or member, clears for new checkout', () => {
  const values = new Map<string, string>(); Object.assign(globalThis, { sessionStorage: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } })
  const input = { items: [{ itemId: '1', version: 0 }], expectedTotalAmount: 10000 }
  const first = requestIdentity('member-a', 'cart-order', input)
  assert.equal(requestIdentity('member-a', 'cart-order', input).key, first.key)
  assert.notEqual(requestIdentity('member-b', 'cart-order', input).key, first.key)
  assert.notEqual(requestIdentity('member-a', 'cart-order', { ...input, expectedTotalAmount: 11000 }).key, first.key)
  const current = requestIdentity('member-a', 'cart-order', input); current.clear()
  assert.notEqual(requestIdentity('member-a', 'cart-order', input).key, current.key)
})

test('장바구니는 SKU ID로 담고 조회하고 수정하고 삭제한다', async () => {
  const calls: { method: string; path: string; body: unknown }[] = []
  const product = { version: 3, name: '반팔 티셔츠', imageUrl: null, options: [{ type: 'COLOR', value: '흰색' }] }
  globalThis.fetch = async (url, options) => {
    const method = options?.method ?? 'GET'
    calls.push({ method, path: new URL(String(url)).pathname, body: options?.body ? JSON.parse(String(options.body)) : undefined })
    if (method === 'DELETE') return new Response(null, { status: 204 })
    const data = method === 'GET' ? { items: [
      { skuId: 101, productId: 8, quantity: 2, unitPrice: 10000, available: 5, status: 'ORDERABLE', product, sellerId: 's-1', originalPrice: 12000, brandName: '드넬' },
      { skuId: 102, productId: 9, quantity: 1, unitPrice: 500, available: 0, status: 'NOT_ORDERABLE', product: null },
    ] } : { skuId: 101, quantity: 2 }
    return Response.json({ success: true, data, error: null })
  }
  const { cart } = createHttpApi('/api')
  await cart.add('101', 2)
  assert.deepEqual(await cart.list(), [
    { skuId: '101', productId: '8', quantity: 2, unitPrice: 10000, available: 5, status: 'ORDERABLE', product, sellerId: 's-1', originalPrice: 12000, brandName: '드넬' },
    { skuId: '102', productId: '9', quantity: 1, unitPrice: 500, available: 0, status: 'NOT_ORDERABLE', product: null },
  ])
  await cart.update('101', 3)
  await cart.remove('101')
  const path = '/api/commercecore/v1/cart/items'
  assert.deepEqual(calls, [
    { method: 'POST', path, body: { skuId: 101, quantity: 2 } },
    { method: 'GET', path, body: undefined },
    { method: 'PATCH', path: `${path}/101`, body: { quantity: 3 } },
    { method: 'DELETE', path: `${path}/101`, body: undefined },
  ])
})

test('이미 담은 상품과 서비스 장애를 다른 오류와 구분한다', async () => {
  const { cart } = createHttpApi('/api')
  for (const [status, code] of [[409, 'ALREADY_IN_CART'], [503, 'SERVICE_UNAVAILABLE']] as const) {
    globalThis.fetch = async () => Response.json({ success: false, data: null, error: { code, message: '안내', requestId: 'r' } }, { status })
    await assert.rejects(cart.add('101', 1), { code })
  }
})
