import { expect, type Page, type Route } from '@playwright/test'

// 주문·환불 화면 테스트용 API 응답 fixture. 계약(commercecore-service.yaml)의 주문 규칙 가운데 화면이 기대는 것만 흉내 낸다.
// 실제 Backend 검증이 아니다.
export interface FakeItem {
  orderItemId: number; skuId: number; productId: number; productVersion: number; quantity: number; unitPrice: number
  discountAmount: number; memberCouponId: string | null; status: string; refundedQuantity: number; refundableQuantity: number
  product: { name: string; imageUrl: string | null; options: { type: string; value: string }[] } | null
}
export interface FakeOrder {
  orderNumber: string; status: string; createdAt: string; expiresAt: string | null; paymentUnconfirmed: boolean; items: FakeItem[]; shippingFee?: number
}
export interface FakeRefund {
  requestId: number; status: string; amount: number; requestedAt: string; completedAt: string | null
  items: { orderItemId: number; quantity: number; amount: number }[]; shippingAmount?: number
}
interface ApiCall { method: string; path: string; key: string | undefined; body: unknown }

export const item = (id: number, overrides: Partial<FakeItem> = {}): FakeItem => ({
  orderItemId: id + 100, skuId: id, productId: id, productVersion: 3, quantity: 1, unitPrice: 10000, discountAmount: 0,
  memberCouponId: null, status: 'PENDING', refundedQuantity: 0, refundableQuantity: 0,
  product: { name: `상품 ${id}`, imageUrl: null, options: [{ type: 'COLOR', value: '흰색' }] }, ...overrides,
})
export const order = (orderNumber: string, overrides: Partial<FakeOrder> = {}): FakeOrder => ({
  orderNumber, status: 'DRAFT', createdAt: '2026-12-17T01:00:00Z', expiresAt: null, paymentUnconfirmed: false, items: [item(1)], ...overrides,
})
const amounts = (value: FakeOrder) => {
  const totalAmount = value.items.reduce((sum, row) => sum + row.unitPrice * row.quantity, 0)
  const discountAmount = value.items.reduce((sum, row) => sum + row.discountAmount, 0)
  // 배송비는 계약상 판매자별 3,000원이지만 기존 화면 테스트의 금액을 바꾸지 않도록 기본 0원이다. 필요한 테스트가 shippingFee 를 지정한다.
  const shippingFee = value.shippingFee ?? 0
  return { ...value, totalAmount, discountAmount, shippingFee, paymentAmount: totalAmount - discountAmount + shippingFee }
}
export const soon = () => new Date(Date.now() + 600000).toISOString()
export const fail = (route: Route, status: number, code: string, message: string) =>
  route.fulfill({ status, json: { success: false, data: null, error: { code, message, requestId: 'r' } } })
export const ok = (route: Route, data: unknown) => route.fulfill({ json: { success: true, data, error: null } })

/** orders 를 직접 바꿔 서버 상태를 만든다. on 이 true 를 돌려주면 기본 응답 대신 쓴다. */
export async function fakeCore(page: Page, options: {
  orders?: FakeOrder[]; refunds?: FakeRefund[]; cart?: unknown[]; coupons?: unknown[]
  on?: (route: Route, call: ApiCall) => Promise<boolean> | boolean
} = {}) {
  const core = { orders: options.orders ?? [], refunds: options.refunds ?? [], cart: options.cart ?? [], coupons: options.coupons ?? [], calls: [] as ApiCall[] }
  const keys = new Map<string, FakeOrder>()
  const sent = (method: string, suffix: string) => core.calls.filter(call => call.method === method && call.path.endsWith(suffix))
  const build = (items: { skuId: number; productVersion: number; quantity: number; memberCouponId?: string | null }[]) =>
    items.map(input => item(input.skuId, { ...input, memberCouponId: input.memberCouponId ?? null, discountAmount: input.memberCouponId ? 1000 : 0 }))
  let sequence = 0
  await page.route(/\/api\/(member|commercecore|catalog|notification|live)\//, async route => {
    const request = route.request(); const path = new URL(request.url()).pathname
    const call: ApiCall = { method: request.method(), path, key: request.headers()['x-idempotency-key'], body: request.postData() ? request.postDataJSON() : undefined }
    if (path.includes('/auth/')) return ok(route, { accessToken: 'token', refreshToken: 'refresh' })
    if (path.endsWith('/members/me')) return ok(route, { memberId: 'buyer', displayName: '회원', email: 'buyer@test.dev', roles: ['USER'] })
    if (path.endsWith('/unread-count')) return ok(route, { unreadCount: 0 })
    core.calls.push(call)
    if (await options.on?.(route, call)) return
    if (path.endsWith('/cart/items')) return ok(route, { items: core.cart })
    if (path.endsWith('/me/coupons')) return ok(route, core.coupons)
    if (path.endsWith('/v1/orders') && call.method === 'POST') {
      const saved = keys.get(call.key ?? '')
      if (saved) return ok(route, amounts(saved))
      const created = order(`PG-${++sequence}`, { items: build((call.body as { items: never[] }).items) })
      core.orders.push(created); keys.set(call.key ?? '', created)
      return ok(route, amounts(created))
    }
    if (path.endsWith('/v1/orders')) return ok(route, { items: core.orders.filter(row => row.status !== 'DRAFT').map(amounts), page: 0, size: 20, totalElements: core.orders.length, totalPages: 1 })
    const [, number, action] = /\/v1\/orders\/([^/]+)(?:\/(\w+))?$/.exec(path) ?? []
    const current = core.orders.find(row => row.orderNumber === number)
    if (!current) return fail(route, 404, 'NOT_FOUND', '주문을 찾을 수 없습니다.')
    if (!action) return ok(route, amounts(current))
    if (action === 'items') {
      current.items = build((call.body as { items: never[] }).items)
      if (current.status === 'PENDING') Object.assign(current, { orderNumber: `PG-${++sequence}-new`, status: 'DRAFT', expiresAt: null })
      return ok(route, amounts(current))
    }
    if (action === 'checkout') {
      if (amounts(current).paymentAmount !== (call.body as { amount: number }).amount) return fail(route, 409, 'AMOUNT_CHANGED', '결제 금액이 변경되었습니다. 바뀐 금액을 확인해 주세요.')
      if (current.status === 'DRAFT') Object.assign(current, { status: 'PENDING', expiresAt: soon() })
      return ok(route, { status: current.status, paymentWindow: current.status === 'PENDING' ? { pgOrderId: `pg-${number}`, pgProvider: 'TOSS', amount: amounts(current).paymentAmount } : null })
    }
    if (action === 'approval') { current.status = 'PAID'; return ok(route, { status: 'PAID', declineMessage: null }) }
    if (action === 'refunds' && call.method === 'GET') return ok(route, core.refunds)
    return fail(route, 404, 'NOT_FOUND', path)
  })
  return { ...core, core, sent }
}

export async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
}

/** 결제창 인증 대역. outcome 을 바꾸면 취소·실패를 흉내 낸다. */
export const fakeAuthentication = (page: Page, outcome: () => string = () => 'authenticated') =>
  page.route('http://127.0.0.1:57040/fixture/authentications', route => {
    const input = route.request().postDataJSON()
    return route.fulfill({ json: { label: 'PG_AUTH_DOUBLE', outcome: outcome(), paymentKey: 'test-key', orderId: input.pgOrderId, amount: input.amount } })
  })
