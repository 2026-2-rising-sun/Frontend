import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import {
  authenticationFor,
  checkoutAuthentication,
  autoCancelNote,
  needsSheetRefresh,
  sheetMessage,
  type PaymentAuthentication,
  type SheetPayment,
} from '../src/domain/orderSheets'
import { activeCheckout } from '../src/features/commerce/activeCheckout'
import { approveAuthenticatedPayment } from '../src/features/commerce/sheetApproval'
import { savedApproval } from '../src/features/commerce/sheetRecovery'
import { isApiError } from '../src/domain/errors'
import { order } from '../src/api/http/mappers'
import { orderBadge } from '../src/components/ui/badgeStatus'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5379' } } })
const pending: SheetPayment = {
  orderNumber: 'OS-A',
  orderStatus: 'PENDING',
  paymentId: 3,
  paymentStatus: 'CREATED',
  pgOrderId: 'pg-A',
  pgProvider: 'TOSS',
  amount: 6000,
  expiresAt: '2026-11-16T12:10:00Z',
  processingExpiresAt: null,
  refundStatus: null,
}
test('새 Cart 주문은 선택 ID/버전·쿠폰SKU·할인후 예상금액과 생성키를 그대로 전달하고 준비로 승인하지 않는다', async () => {
  const calls: { path: string; options?: RequestInit }[] = []
  globalThis.fetch = async (url, options) => {
    calls.push({ path: new URL(String(url)).pathname, options })
    return Response.json({ order: { orderNumber: 'OS-A' }, payment: pending })
  }
  const api = createHttpApi('/api')
  const input = {
    cartItems: [{ itemId: '11', version: 8 }],
    buyerName: '회원',
    buyerPhone: '01012345678',
    expectedAmount: 6000,
    couponId: 'coupon',
    couponSkuId: '71',
  }
  await api.orderSheets.create(input, 'same-create-key')
  await api.orderSheets.create(input, 'same-create-key')
  for (const call of calls) {
    assert.equal(call.path, '/api/commercecore/v1/order-sheets')
    assert.deepEqual(JSON.parse(String(call.options?.body)), {
      ...input,
      cartItems: [{ itemId: 11, version: 8 }],
      couponSkuId: 71,
    })
    assert.equal(new Headers(call.options?.headers).get('X-Idempotency-Key'), 'same-create-key')
  }
  await api.orderSheets.prepare('OS-A')
  await api.orderSheets.checkout('OS-A')
  assert.equal(
    calls.some((c) => c.path.endsWith('/approval')),
    false,
  )
})
test('단건은 상품ID를 대체하지 않고 확인된SKU와 수량을 보내며202/UNKNOWN은 같은승인키로 보존한다', async () => {
  const calls: { path: string; options?: RequestInit }[] = []
  globalThis.fetch = async (url, options) => {
    calls.push({ path: new URL(String(url)).pathname, options })
    return Response.json(
      { ...pending, orderStatus: 'PROCESSING', paymentStatus: 'UNKNOWN' },
      { status: 202 },
    )
  }
  const api = createHttpApi('/api')
  await api.orderSheets.create(
    {
      items: [{ skuId: '71', quantity: 2 }],
      buyerName: '회원',
      buyerPhone: '01012345678',
      expectedAmount: 6000,
    },
    'create',
  )
  assert.deepEqual(JSON.parse(String(calls[0].options?.body)).items, [{ skuId: 71, quantity: 2 }])
  const body = { paymentKey: 'authenticated-key', pgOrderId: 'pg-A', amount: 6000 }
  for (let i = 0; i < 2; i++) {
    const p = await api.orderSheets.approve('OS-A', body, 'stable-approval')
    assert.equal(p.paymentStatus, 'UNKNOWN')
  }
  assert.equal(
    new Headers(calls[1].options?.headers).get('X-Idempotency-Key'),
    new Headers(calls[2].options?.headers).get('X-Idempotency-Key'),
  )
  assert.deepEqual(calls[1].options?.body, calls[2].options?.body)
})
test('새active로번호분실을복구하고없으면옛결제묶음을조회하지않는다', async () => {
  const paths: string[] = []
  globalThis.fetch = async (url) => {
    paths.push(new URL(String(url)).pathname)
    return Response.json({ order: { orderNumber: 'OS-lost' }, payment: pending })
  }
  assert.equal(await activeCheckout(createHttpApi('/api')), '/order-sheets/OS-lost')
  assert.equal(paths.length, 1)
  const empty: string[] = []
  globalThis.fetch = async (url) => {
    empty.push(new URL(String(url)).pathname)
    return new Response(null, { status: 204 })
  }
  assert.equal(await activeCheckout(createHttpApi('/api')), null)
  assert.deepEqual(empty, ['/api/commercecore/v1/order-sheets/active'])
})
test('UNKNOWN·환불요청은성공이나실패로확정하지않고실제환불결과를구분한다', () => {
  assert.equal(
    needsSheetRefresh({ ...pending, orderStatus: 'PROCESSING', paymentStatus: 'UNKNOWN' }),
    true,
  )
  assert.equal(
    needsSheetRefresh({ ...pending, orderStatus: 'EXPIRED', paymentStatus: 'APPROVING' }),
    true,
  )
  assert.equal(
    needsSheetRefresh({ ...pending, orderStatus: 'EXPIRED', paymentStatus: 'UNKNOWN' }),
    true,
  )
  assert.match(
    sheetMessage({ ...pending, orderStatus: 'EXPIRED', refundStatus: 'REQUESTED' }),
    /기다리고/,
  )
  assert.doesNotMatch(
    sheetMessage({ ...pending, orderStatus: 'EXPIRED', refundStatus: 'REQUESTED' }),
    /완료/,
  )
  assert.match(
    sheetMessage({ ...pending, orderStatus: 'EXPIRED', refundStatus: 'SUCCEEDED' }),
    /완료/,
  )
  assert.match(sheetMessage({ ...pending, orderStatus: 'FAILED' }), /취소되었어요/)
})

test('네트워크 시간초과는 승인 실패로 만들거나 자동 재전송하지 않고 같은 요청 식별자를 남긴다', async () => {
  const { createHttpClient } = await import('../src/api/http/client')
  const { requestIdentity } = await import('../src/features/commerce/checkoutRecovery')
  let calls = 0
  globalThis.fetch = async (_url, options) => {
    calls++
    return new Promise((_resolve, reject) =>
      options?.signal?.addEventListener('abort', () => reject(new Error('timeout')), {
        once: true,
      }),
    )
  }
  const payload = { paymentKey: 'authenticated', pgOrderId: 'pg-A', amount: 6000 }
  const before = requestIdentity('timeout-member', 'sheet-approval:OS-A', payload).key
  await assert.rejects(
    createHttpClient('/api')('/commercecore/v1/order-sheets/OS-A/payment/approval', {
      method: 'POST',
      timeoutMs: 1,
      body: payload,
    }),
    /같은 주문/,
  )
  assert.equal(calls, 1)
  assert.equal(requestIdentity('timeout-member', 'sheet-approval:OS-A', payload).key, before)
})

test('새active409는정책미연결주문부재로해석하거나legacy우회하지않는다', async () => {
  const paths: string[] = []
  globalThis.fetch = async (url) => {
    paths.push(new URL(String(url)).pathname)
    return Response.json(
      { code: 'CONFLICT', message: '기존 진행 주문의 연결을 확인해 주세요.' },
      { status: 409 },
    )
  }
  await assert.rejects(activeCheckout(createHttpApi('/api')), /기존 진행 주문/)
  assert.deepEqual(paths, ['/api/commercecore/v1/order-sheets/active'])
})

test('계약에 추가된 취소·보상 대기와 환불 UNKNOWN·COMPLETED 문구와 조회 여부', () => {
  assert.equal(
    sheetMessage({ ...pending, orderStatus: 'CANCEL_PENDING' }),
    '주문 취소를 처리하고 있어요',
  )
  assert.equal(
    sheetMessage({ ...pending, orderStatus: 'COMPENSATION_PENDING', refundStatus: 'REQUESTED' }),
    '결제 확인이 늦어 자동 취소하고 있어요',
  )
  assert.equal(
    sheetMessage({ ...pending, orderStatus: 'EXPIRED', refundStatus: 'UNKNOWN' }),
    '환불 결과를 확인하고 있어요',
  )
  assert.equal(
    sheetMessage({ ...pending, orderStatus: 'EXPIRED', refundStatus: 'COMPLETED' }),
    sheetMessage({ ...pending, orderStatus: 'EXPIRED', refundStatus: 'SUCCEEDED' }),
  )
  assert.equal(
    needsSheetRefresh({ ...pending, orderStatus: 'CANCEL_PENDING', paymentStatus: 'APPROVED' }),
    true,
  )
  assert.equal(
    needsSheetRefresh({
      ...pending,
      orderStatus: 'COMPENSATION_PENDING',
      paymentStatus: 'APPROVED',
      refundStatus: 'FAILED',
    }),
    true,
  )
  assert.equal(
    needsSheetRefresh({
      ...pending,
      orderStatus: 'EXPIRED',
      paymentStatus: 'APPROVED',
      refundStatus: 'UNKNOWN',
    }),
    true,
  )
  assert.equal(
    needsSheetRefresh({
      ...pending,
      orderStatus: 'EXPIRED',
      paymentStatus: 'APPROVED',
      refundStatus: 'COMPLETED',
    }),
    false,
  )
})
test('만료(10분 TTL)는 기한 문구를 보여 주고 조회를 멈춘다', () => {
  const expired = { ...pending, orderStatus: 'EXPIRED' as const }
  assert.equal(sheetMessage(expired), '주문 기한이 지났어요')
  assert.equal(needsSheetRefresh(expired), false)
})
test('결제창 503 PG_UNAVAILABLE은 ApiError.code로 구분된다', async () => {
  globalThis.fetch = async () =>
    Response.json(
      {
        success: false,
        data: null,
        error: { code: 'PG_UNAVAILABLE', message: '지금 결제를 받을 수 있는 PG가 없습니다.' },
      },
      { status: 503 },
    )
  await assert.rejects(
    createHttpApi('/api').orderSheets.checkout('OS-A'),
    (e: unknown) => isApiError(e) && e.code === 'PG_UNAVAILABLE',
  )
})
test('승인 거절(200 PENDING·DECLINED)이면 저장한 인증과 승인 키를 지우고, 재결제는 새 키로 보낸다', async () => {
  const keys: string[] = []
  const declined = { ...pending, paymentStatus: 'DECLINED', pgOrderId: null, pgProvider: null }
  let current = pending
  globalThis.fetch = async (url, options) => {
    if (options?.method === 'POST') {
      keys.push(new Headers(options.headers).get('X-Idempotency-Key') ?? '')
      return Response.json(
        current === pending
          ? declined
          : { ...current, orderStatus: 'PAID', paymentStatus: 'APPROVED' },
      )
    }
    return Response.json({ order: {}, payment: current })
  }
  const api = createHttpApi('/api').orderSheets
  const first = await approveAuthenticatedPayment(api, 'decline-member', 'OS-A', {
    paymentKey: 'pk-decline-1',
    pgOrderId: 'pg-A',
    amount: 6000,
  })
  assert.equal(first.paymentStatus, 'DECLINED')
  assert.equal(savedApproval('decline-member', 'OS-A'), null)
  current = { ...pending, pgOrderId: 'pg-A-2' }
  const second = await approveAuthenticatedPayment(api, 'decline-member', 'OS-A', {
    paymentKey: 'shopping-2',
    pgOrderId: 'pg-A-2',
    amount: 6000,
  })
  assert.equal(second.orderStatus, 'PAID')
  assert.equal(keys.length, 2)
  assert.notEqual(keys[0], keys[1])
})
test('승인 409는 이미 처리된 요청 안내로 바꾸고 결과는 재조회에 맡긴다', async () => {
  globalThis.fetch = async (_url, options) =>
    options?.method === 'POST'
      ? Response.json({ code: 'STALE_CHECKOUT', message: 'x' }, { status: 409 })
      : Response.json({ order: {}, payment: pending })
  await assert.rejects(
    approveAuthenticatedPayment(createHttpApi('/api').orderSheets, 'conflict-member', 'OS-A', {
      paymentKey: 'k',
      pgOrderId: 'pg-A',
      amount: 6000,
    }),
    /이미 처리된 결제 요청이에요/,
  )
})
test('옛 주문 목록도 취소·보상 대기와 부분 환불 상태를 읽고 배지로 보여 준다', () => {
  for (const status of ['CANCEL_PENDING', 'COMPENSATION_PENDING']) {
    const mapped = order({
      orderNumber: 'O-1',
      productName: 'p',
      unitPrice: 1,
      quantity: 1,
      totalAmount: 1,
      createdAt: '',
      expiresAt: null,
      status,
    })
    assert.equal(orderBadge(mapped.status), 'canceling')
  }
  const partial = order({
    orderNumber: 'O-2',
    productName: 'p',
    unitPrice: 1,
    quantity: 1,
    totalAmount: 1,
    createdAt: '',
    expiresAt: null,
    status: 'PARTIALLY_REFUNDED',
  })
  assert.equal(partial.status, 'PARTIALLY_REFUNDED')
  assert.equal(orderBadge(partial.status), 'partiallyRefunded')
})

test('결제창 pgProvider로 인증을 고르고, null·모르는 PG·설정 없는 PG면 시작하지 않는다', () => {
  const toss: PaymentAuthentication = { authenticate: async () => null }
  const mock2: PaymentAuthentication = { authenticate: async () => null }
  const map = { TOSS: toss, MOCK_2: mock2 }
  assert.equal(authenticationFor(map, 'TOSS'), toss)
  assert.equal(authenticationFor(map, 'MOCK_2'), mock2)
  assert.equal(authenticationFor(map, null), null)
  assert.equal(authenticationFor(map, 'KCP'), null)
  assert.equal(authenticationFor({ MOCK_2: mock2 }, 'TOSS'), null)
  assert.equal(authenticationFor(null, 'MOCK_2'), null)
})

test('결제창 응답 검사: pgProvider null·모르는 값은 결제사 확인 안내, 설정 없는 PG는 설정 안내, 정상은 그 PG 인증', () => {
  const toss: PaymentAuthentication = { authenticate: async () => null }
  const ready = { ...pending, pgOrderId: 'pg-B', amount: 6000 }
  assert.deepEqual(
    checkoutAuthentication({ ...ready, pgOrderId: null, pgProvider: null }, 6000, { TOSS: toss }),
    { error: '결제사를 확인하지 못했어요. 다시 시도해 주세요.' },
  )
  assert.deepEqual(
    checkoutAuthentication({ ...ready, pgProvider: 'KCP' as never }, 6000, { TOSS: toss }),
    { error: '결제사를 확인하지 못했어요. 다시 시도해 주세요.' },
  )
  assert.deepEqual(
    checkoutAuthentication({ ...ready, pgProvider: 'MOCK_2' }, 6000, { TOSS: toss }),
    { error: '결제 인증 설정이 준비되지 않았어요. 주문 기한 안에 다시 확인해 주세요.' },
  )
  assert.deepEqual(checkoutAuthentication({ ...ready, amount: 5000 }, 6000, { TOSS: toss }), {
    error: '최신 결제 준비 상태를 다시 확인해 주세요.',
  })
  assert.deepEqual(checkoutAuthentication(ready, 6000, { TOSS: toss }), {
    authentication: toss,
    pgOrderId: 'pg-B',
    pgProvider: 'TOSS',
  })
})

test('결제 확인이 늦어 자동 취소된 주문만 따로 안내하고, 결제 시도 실패는 실패라고 말하지 않는다', () => {
  const base = {
    orderNumber: 'PG-1',
    paymentId: 1,
    paymentStatus: 'UNKNOWN',
    pgOrderId: 'pg',
    pgProvider: 'TOSS',
    amount: 1000,
    expiresAt: '',
    processingExpiresAt: null,
    refundStatus: null,
  } as const
  const compensation = (outcome: 'SUCCEEDED' | 'NO_CHARGE' | null) => ({
    requestId: 'c',
    status: 'COMPLETED' as const,
    outcome,
    completedAt: null,
  })
  assert.equal(autoCancelNote({ ...base, orderStatus: 'CANCELLED', compensation: null }), null)
  assert.equal(
    autoCancelNote({ ...base, orderStatus: 'PAID', compensation: compensation('SUCCEEDED') }),
    null,
  )
  assert.match(
    autoCancelNote({ ...base, orderStatus: 'CANCELLED', compensation: compensation('SUCCEEDED') })!,
    /취소했어요/,
  )
  assert.match(
    autoCancelNote({ ...base, orderStatus: 'CANCELLED', compensation: compensation('NO_CHARGE') })!,
    /없어요/,
  )
  assert.match(
    autoCancelNote({
      ...base,
      orderStatus: 'COMPENSATION_PENDING',
      compensation: compensation(null),
    })!,
    /자동으로 취소해요/,
  )
  assert.equal(
    sheetMessage({ ...base, orderStatus: 'CANCELLED', compensation: compensation('SUCCEEDED') }),
    '결제가 확인되지 않아 자동 취소되었어요',
  )
  // 늦은 승인 보상은 주문 상태가 EXPIRED·FAILED로 남는다.
  assert.match(
    autoCancelNote({ ...base, orderStatus: 'EXPIRED', compensation: compensation('SUCCEEDED') })!,
    /취소했어요/,
  )
  assert.equal(
    sheetMessage({ ...base, orderStatus: 'EXPIRED', compensation: compensation('NO_CHARGE') }),
    '결제가 확인되지 않아 자동 취소되었어요',
  )
  assert.equal(
    sheetMessage({ ...base, orderStatus: 'FAILED', compensation: compensation(null) }),
    '결제가 확인되지 않아 자동 취소되었어요',
  )
  assert.equal(autoCancelNote({ ...base, orderStatus: 'EXPIRED', compensation: null }), null)
  assert.doesNotMatch(sheetMessage({ ...base, orderStatus: 'FAILED' }), /실패/)
})
