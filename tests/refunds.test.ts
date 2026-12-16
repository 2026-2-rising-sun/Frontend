import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createRefunds, type RefundDto } from '../src/api/http/refunds'
import type { HttpClient } from '../src/api/http/client'
import { refundPending } from '../src/domain/refunds'

const refund: RefundDto = {
  id: 51,
  paymentGroupNumber: 'PG-1',
  refundAmount: 1900,
  cumulativeRefundAmount: 0,
  status: 'PROCESSING',
  requestedAt: '2026-10-16T00:00:00Z',
  resolvedAt: null,
  targets: [
    {
      cartItemId: null,
      orderId: 301,
      productId: 1,
      productName: '상품',
      quantity: 2,
      refundAmount: 1900,
    },
  ],
  recovery: { retryCount: 0, retryExhausted: false, nextActionAt: '2026-10-16T00:00:00Z' },
}

test('구매자 상세는 결제 묶음과 환불 ID를 함께 사용한다', async () => {
  const api = createRefunds((async (path: string) => {
    assert.equal(path, '/commercecore/v1/payment-groups/PG-1/refunds/51')
    return { ...refund, targets: [{ ...refund.targets[0], cartItemId: 101 }] }
  }) as HttpClient)
  assert.equal((await api.get('PG-1', '51')).targets[0].cartItemId, '101')
})

test('처리 중 환불은 대기로 보고 실패한 환불은 대기로 보지 않는다', () => {
  const mapped = { ...refund, id: '51', targets: [] }
  assert.equal(refundPending(mapped), true)
  assert.equal(refundPending({ ...mapped, status: 'UNKNOWN' }), true)
  assert.equal(refundPending({ ...mapped, status: 'SUCCESS' }), false)
  assert.equal(refundPending({ ...mapped, status: 'FAILED' }), false)
})

test('구매자 목록은 결제 묶음 번호를 인코딩하고 식별자를 문자열로 바꾼다', async () => {
  const api = createRefunds((async (path: string) => {
    assert.equal(path, '/commercecore/v1/payment-groups/PG%2F1/refunds')
    return [{ ...refund, targets: [{ ...refund.targets[0], cartItemId: 101 }] }]
  }) as HttpClient)
  const [mapped] = await api.list('PG/1')
  assert.equal(mapped.id, '51')
  assert.deepEqual(mapped.targets[0], {
    ...refund.targets[0],
    cartItemId: '101',
    orderId: '301',
    productId: '1',
  })
  assert.equal(mapped.paymentGroupNumber, 'PG-1')
})

test('판매자 목록·상세는 판매자 전용 계약과 페이지를 사용한다', async () => {
  const calls: { path: string; options: unknown }[] = []
  const { paymentGroupNumber: _number, ...sellerRefund } = refund
  const api = createRefunds((async (path: string, options: unknown) => {
    calls.push({ path, options })
    return path.endsWith('/refunds') ? [sellerRefund] : sellerRefund
  }) as HttpClient)
  const list = await api.listSeller({ page: 2, size: 20 })
  const detail = await api.getSeller('51')
  assert.equal(list[0].id, '51')
  assert.equal(detail.targets[0].orderId, '301')
  assert.ok(!('paymentGroupNumber' in detail))
  assert.deepEqual(calls, [
    { path: '/commercecore/v1/seller/refunds', options: { query: { page: 2, size: 20 } } },
    { path: '/commercecore/v1/seller/refunds/51', options: undefined },
  ])
})

test('선택 환불 대상은 식별자와 불가 이유를 유지한다', async () => {
  const api = createRefunds((async (path: string) => {
    assert.equal(path, '/commercecore/v1/payment-groups/PG%2F1/refundable-targets')
    return [
      {
        orderId: 301,
        cartItemId: 101,
        productName: '선택 상품',
        quantity: 2,
        refundAmount: 900,
        refundable: true,
        unavailableReason: null,
      },
      {
        orderId: 302,
        cartItemId: null,
        productName: '직접 주문',
        quantity: 1,
        refundAmount: 500,
        refundable: false,
        unavailableReason: 'CART_ITEM_UNAVAILABLE',
      },
    ]
  }) as HttpClient)
  const targets = await api.targets('PG/1')
  assert.equal(targets[0].cartItemId, '101')
  assert.equal(targets[0].orderId, '301')
  assert.equal(targets[1].cartItemId, null)
  assert.equal(targets[1].unavailableReason, 'CART_ITEM_UNAVAILABLE')
})

test('수량 환불은 orderId·quantity 본문과 멱등성 키를 보내고 잘못된 선택은 보내지 않는다', async () => {
  const api = createRefunds((async (path: string, options: unknown) => {
    assert.equal(path, '/commercecore/v1/payment-groups/PG-1/refunds')
    assert.deepEqual(options, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'item-key' },
      body: { items: [{ orderId: 301, quantity: 1 }] },
    })
    return refund
  }) as HttpClient)
  assert.equal(
    (await api.requestItems('PG-1', [{ orderId: '301', quantity: 1 }], 'item-key')).id,
    '51',
  )
  const blocked = createRefunds((async () => {
    throw new Error('서버 호출 금지')
  }) as HttpClient)
  for (const items of [
    [],
    [{ orderId: '301', quantity: 0 }],
    [
      { orderId: '301', quantity: 1 },
      { orderId: '301', quantity: 2 },
    ],
    [{ orderId: 'x', quantity: 1 }],
    [{ orderId: '301', quantity: 1.5 }],
  ]) {
    await assert.rejects(blocked.requestItems('PG-1', items, 'key'), /환불할 상품과 수량/)
  }
})
