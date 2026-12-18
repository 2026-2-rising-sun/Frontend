import { strict as assert } from 'node:assert'
import { beforeEach, test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import { createHttpClient } from '../src/api/http/client'
import { isApiError } from '../src/domain/errors'
import { selectAuthentication, type Order, type PaymentAuthentication } from '../src/domain/orders'
import type { Api } from '../src/domain/ports'
import { cartOrder, directOrder, startOrder } from '../src/features/commerce/startOrder'
import { approveAuthenticatedPayment } from '../src/features/commerce/sheetApproval'
import { savedApproval } from '../src/features/commerce/sheetRecovery'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5379' } } })

interface Call { path: string; method?: string; key: string | null; body: unknown }
let calls: Call[] = []
beforeEach(() => { calls = [] })
function serve(data: unknown) {
  globalThis.fetch = async (url, options) => {
    calls.push({
      path: new URL(String(url)).pathname,
      method: options?.method,
      key: new Headers(options?.headers).get('X-Idempotency-Key'),
      body: options?.body ? JSON.parse(String(options.body)) : undefined,
    })
    return Response.json({ success: true, data, error: null })
  }
}
const dto = {
  orderNumber: 'PG-1', status: 'DRAFT', totalAmount: 20000, discountAmount: 2000, paymentAmount: 18000,
  createdAt: '2026-12-17T01:00:00Z', expiresAt: null, paymentUnconfirmed: false,
  items: [{
    orderItemId: 71, skuId: 101, productId: 8, productVersion: 3, quantity: 2, unitPrice: 10000, discountAmount: 2000,
    memberCouponId: 'c-1', status: 'PENDING', refundedQuantity: 0, refundableQuantity: 0, product: null,
  }],
}

test('주문 요청은 계약의 경로·본문·멱등키로 보내고 SKU와 상품 ID를 문자열로 읽는다', async () => {
  serve(dto)
  const { orders } = createHttpApi('/api')
  const created = await orders.create({ cartOrder: true, items: [{ skuId: '101', productVersion: 3, quantity: 2, memberCouponId: 'c-1' }] }, 'key-1')
  assert.equal(created.items[0].skuId, '101')
  assert.equal(created.items[0].productId, '8')
  assert.equal(created.items[0].product, null)
  await orders.changeItems('PG-1', [{ skuId: '101', productVersion: 3, quantity: 1, memberCouponId: null }])
  await orders.checkout('PG-1', 18000)
  await orders.approve('PG-1', { paymentKey: 'pk', pgOrderId: 'pg-1', amount: 18000 } as never)
  const base = '/api/commercecore/v1/orders'
  assert.deepEqual(calls, [
    { path: base, method: 'POST', key: 'key-1', body: { cartOrder: true, items: [{ skuId: 101, productVersion: 3, quantity: 2, memberCouponId: 'c-1' }] } },
    { path: `${base}/PG-1/items`, method: 'PUT', key: null, body: { items: [{ skuId: 101, productVersion: 3, quantity: 1, memberCouponId: null }] } },
    { path: `${base}/PG-1/checkout`, method: 'POST', key: null, body: { amount: 18000 } },
    { path: `${base}/PG-1/approval`, method: 'POST', key: null, body: { paymentKey: 'pk', pgOrderId: 'pg-1' } },
  ])
})

test('주문의 배송비는 그대로 읽고 없으면 비워 둔다', async () => {
  serve({ ...dto, shippingFee: 3000, paymentAmount: 21000 })
  assert.equal((await createHttpApi('/api').orders.get('PG-1')).shippingFee, 3000)
  serve(dto)
  assert.equal((await createHttpApi('/api').orders.get('PG-1')).shippingFee, undefined)
})

test('주문 오류 코드는 그대로 구분한다', async () => {
  const codes = ['AMOUNT_CHANGED', 'OUT_OF_STOCK', 'PRODUCT_NOT_ORDERABLE', 'COUPON_UNAVAILABLE', 'ORDER_NOT_EDITABLE', 'REFUND_NOT_ALLOWED']
  for (const code of codes) {
    globalThis.fetch = async () => Response.json({ success: false, data: null, error: { code, message: 'x' } }, { status: 409 })
    await assert.rejects(createHttpApi('/api').orders.checkout('PG-1', 1), (e: unknown) => isApiError(e) && e.code === code)
  }
})

const orderApi = (create: Api['orders']['create'], cart: Api['cart']['list'] = async () => []) =>
  ({ orders: { create }, cart: { list: cart } }) as unknown as Api
const query = (skuId = '101') => new URLSearchParams({ skuId, productVersion: '3', quantity: '2' })

test('화면이 두 번 실행돼도 주문 요청은 하나이고, 주문을 받으면 다음 주문은 새 키를 쓴다', async () => {
  const keys: string[] = []
  const api = orderApi(async (_input, key) => { keys.push(key); return { orderNumber: `PG-${keys.length}` } as Order })
  const start = () => startOrder(api, 'm1', '/checkout?a', () => directOrder(query()))
  assert.deepEqual(await Promise.all([start(), start()]), ['PG-1', 'PG-1'])
  assert.equal(keys.length, 1)
  await start()
  assert.notEqual(keys[0], keys[1])
})

test('응답을 받지 못하면 같은 입력은 같은 키로, 다른 입력은 새 키로 보낸다', async () => {
  const keys: string[] = []
  const api = orderApi(async (_input, key) => { keys.push(key); throw new Error('offline') })
  const start = (skuId?: string) => startOrder(api, 'm2', '/checkout?a', () => directOrder(query(skuId)))
  await assert.rejects(start()); await assert.rejects(start()); await assert.rejects(start('102'))
  assert.equal(keys[0], keys[1])
  assert.notEqual(keys[1], keys[2])
})

test('첫 주문의 응답을 받지 못해 키가 남아도 다시 주문하기는 새 키를 쓴다', async () => {
  const keys: string[] = []
  const api = orderApi(async (_input, key) => { keys.push(key); throw new Error('offline') })
  await assert.rejects(startOrder(api, 'm3', '/checkout?a', () => directOrder(query())))
  await assert.rejects(startOrder(api, 'm3', 'reorder:PG-1', () => directOrder(query())))
  assert.notEqual(keys[0], keys[1])
})

test('바로 구매 주소의 SKU·버전·수량이 올바르지 않으면 주문하지 않는다', () => {
  assert.deepEqual(directOrder(query()), { cartOrder: false, items: [{ skuId: '101', productVersion: 3, quantity: 2 }] })
  for (const bad of ['skuId', 'productVersion', 'quantity']) {
    const params = query(); params.set(bad, '0')
    assert.throws(() => directOrder(params), /다시 주문해 주세요/)
  }
})

test('장바구니 주문은 지금 장바구니의 수량과 상품 버전을 보내고, 주문할 수 없는 상품이 있으면 멈춘다', async () => {
  const row = (skuId: string, status = 'ORDERABLE') => ({ skuId, productId: '8', quantity: 4, unitPrice: 1, available: 9, status, product: { version: 7, name: 'n', imageUrl: null, options: [] } })
  const api = orderApi(async () => ({}) as Order, async () => [row('101'), row('102'), row('103', 'OUT_OF_STOCK')] as never)
  assert.deepEqual(await cartOrder(api, new URLSearchParams({ skuIds: '102,101' })), {
    cartOrder: true,
    items: [{ skuId: '102', productVersion: 7, quantity: 4 }, { skuId: '101', productVersion: 7, quantity: 4 }],
  })
  await assert.rejects(cartOrder(api, new URLSearchParams({ skuIds: '101,103' })), /장바구니가 바뀌어/)
  await assert.rejects(cartOrder(api, new URLSearchParams({ skuIds: '999' })), /장바구니가 바뀌어/)
  await assert.rejects(cartOrder(api, new URLSearchParams()), /선택해 주세요/)
})

test('결제창은 응답의 pgProvider로 고르고, 모르는 PG·다른 금액·설정 없는 PG면 열지 않는다', () => {
  const toss: PaymentAuthentication = { authenticate: async () => null }
  const paymentWindow = { pgOrderId: 'pg-1', pgProvider: 'TOSS', amount: 6000 }
  assert.deepEqual(selectAuthentication(paymentWindow, 6000, { TOSS: toss }), { authentication: toss, pgProvider: 'TOSS' })
  assert.match(JSON.stringify(selectAuthentication({ ...paymentWindow, pgProvider: 'KCP' }, 6000, { TOSS: toss })), /결제사를 확인하지 못했어요/)
  assert.match(JSON.stringify(selectAuthentication({ ...paymentWindow, amount: 5000 }, 6000, { TOSS: toss })), /금액이 달라졌어요/)
  assert.match(JSON.stringify(selectAuthentication({ ...paymentWindow, pgProvider: 'MOCK_2' }, 6000, { TOSS: toss })), /지금은 결제할 수 없어요/)
})

test('승인이 거절되면 저장한 인증 결과를 지우고 사유를 돌려준다', async () => {
  const payment = { paymentKey: 'pk', pgOrderId: 'pg-1', amount: 18000 }
  const api = {
    get: async () => ({ status: 'PENDING', paymentAmount: 18000 }) as Order,
    approve: async () => ({ status: 'PENDING', declineMessage: '한도 초과' }) as const,
  }
  assert.deepEqual(await approveAuthenticatedPayment(api, 'decline-member', 'PG-1', payment), { status: 'PENDING', declineMessage: '한도 초과' })
  assert.equal(savedApproval('decline-member', 'PG-1'), null)
})

test('승인 응답을 받지 못하면 자동으로 다시 보내지 않고 인증 결과를 남긴다', async () => {
  const payment = { paymentKey: 'pk', pgOrderId: 'pg-1', amount: 18000 }
  let posts = 0
  const api = {
    get: async () => ({ status: 'PENDING', paymentAmount: 18000 }) as Order,
    approve: async () => { posts++; throw new Error('offline') },
  }
  await assert.rejects(approveAuthenticatedPayment(api, 'lost-member', 'PG-1', payment), /offline/)
  assert.equal(posts, 1)
  assert.deepEqual(savedApproval('lost-member', 'PG-1'), payment)
})

test('시간이 초과되면 NETWORK 오류로 알리고 다시 보내지 않는다', async () => {
  let posts = 0
  globalThis.fetch = async (_url, options) => {
    posts++
    return new Promise((_resolve, reject) => options?.signal?.addEventListener('abort', () => reject(new Error('timeout')), { once: true }))
  }
  await assert.rejects(createHttpClient('/api')('/x', { method: 'POST', timeoutMs: 1, body: {} }), { code: 'NETWORK' })
  assert.equal(posts, 1)
})

test('기한이 지나 만료된 승인도 인증 결과를 지우고 사유를 돌려준다', async () => {
  const payment = { paymentKey: 'pk', pgOrderId: 'pg-1', amount: 18000 }
  const api = {
    get: async () => ({ status: 'PENDING', paymentAmount: 18000 }) as Order,
    approve: async () => ({ status: 'EXPIRED', declineMessage: '승인 기한이 지났어요' }) as const,
  }
  assert.deepEqual(await approveAuthenticatedPayment(api, 'expired-member', 'PG-1', payment), { status: 'EXPIRED', declineMessage: '승인 기한이 지났어요' })
  assert.equal(savedApproval('expired-member', 'PG-1'), null)
})
