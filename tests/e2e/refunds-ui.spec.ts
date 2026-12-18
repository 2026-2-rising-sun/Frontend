import { test, expect } from '@playwright/test'
import { fail, fakeCore, item, login, ok, order, type FakeRefund } from './support/fakeOrders'

const paid = (overrides = {}) => item(1, { status: 'PAID', quantity: 3, refundableQuantity: 3, ...overrides })
const refund = (overrides: Partial<FakeRefund> = {}): FakeRefund => ({
  requestId: 51, status: 'PENDING', amount: 9000, requestedAt: '2026-12-18T01:00:00Z', completedAt: null,
  items: [{ orderItemId: 101, quantity: 1, amount: 9000 }], ...overrides,
})

test('주문 내역은 주문마다 묶어 보여 주고 환불할 수 있는 품목에만 환불 신청을 둔다', async ({ page }) => {
  await fakeCore(page, { orders: [
    order('PG-WAIT', { status: 'PENDING', items: [item(4)] }),
    order('PG-PAID', { status: 'PAID', items: [paid(), item(2, { status: 'REFUNDED', refundedQuantity: 1 }), item(3, { status: 'PAID', product: null })] }),
    order('PG-LATE', { status: 'EXPIRED', paymentUnconfirmed: true, items: [item(5)] }),
  ] })
  await login(page); await page.goto('/orders/lookup')
  const cards = page.getByRole('main').getByRole('listitem')
  await expect(cards).toHaveCount(3)
  await expect(cards.nth(0).getByRole('link', { name: '이어서 결제' })).toHaveAttribute('href', '/order-sheets/PG-WAIT')
  await expect(cards.nth(0).getByRole('button')).toHaveCount(0)
  await expect(cards.nth(1).getByRole('link', { name: '환불 신청' })).toHaveCount(1)
  await expect(cards.nth(1).getByRole('link', { name: '환불 신청' })).toHaveAttribute('href', '/order-sheets/PG-PAID?refund=101')
  await expect(cards.nth(1).getByText('상품 정보를 불러올 수 없어요')).toBeVisible()
  await expect(cards.nth(2).getByText('결제된 금액이 있으면 환불해 드려요.')).toBeVisible()
  await page.goto('/orders/claims')
  await expect(page.getByRole('tab')).toHaveCount(0)
  await expect(cards).toHaveCount(1); await expect(cards.getByText('환불 완료')).toBeVisible()
})

test('수량을 줄여 환불을 신청하고, 응답을 잃으면 같은 키로 다시 보내며 접수한 금액을 보여 준다', async ({ page }) => {
  let lose = true
  const { core, sent } = await fakeCore(page, { orders: [order('PG-PAID', { status: 'PAID', items: [paid({ memberCouponId: 'c1', discountAmount: 3000 })] })], async on(route, call) {
    if (call.method !== 'POST' || !call.path.endsWith('/refunds')) return false
    if (lose) { lose = false; await route.abort('connectionreset'); return true }
    core.orders[0].items[0].refundableQuantity = 1; core.refunds = [refund({ amount: 18000, items: [{ orderItemId: 101, quantity: 2, amount: 18000 }] })]
    await ok(route, { requestId: 51, status: 'PENDING', amount: 18000 }); return true
  } })
  await login(page); await page.goto('/order-sheets/PG-PAID')
  await page.getByRole('button', { name: '환불 신청', exact: true }).click()
  const panel = page.getByRole('region', { name: '환불 신청', exact: true })
  await expect(panel.getByText('쿠폰을 쓴 품목의 수량을 모두 환불하면 쿠폰을 돌려드려요.')).toBeVisible()
  await expect(panel.getByText(/예상/)).toHaveCount(0)
  await panel.getByRole('button', { name: '수량 줄이기' }).click()
  for (let i = 0; i < 2; i++) {
    await panel.getByRole('button', { name: '환불 신청', exact: true }).click()
    await panel.getByRole('button', { name: '환불 신청하기' }).click()
    if (i === 0) await expect(panel.getByText('환불 신청 결과를 확인하지 못했어요. 다시 신청해 주세요.')).toBeVisible()
  }
  await expect(page.getByText('환불을 접수했어요. 환불 금액은 18,000원이에요.')).toBeVisible()
  const posts = sent('POST', '/refunds')
  expect(posts).toHaveLength(2); expect(posts[0].key).toBeTruthy(); expect(posts[1].key).toBe(posts[0].key)
  expect(posts[1].body).toEqual({ items: [{ orderItemId: 101, quantity: 2 }] })
  await expect(page.getByText('환불 처리 중').first()).toBeVisible()
  await expect(page.getByRole('link', { name: '환불 상세', exact: true })).toHaveAttribute('href', '/payment-groups/PG-PAID/refunds/51')
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => key.includes('refund')))).toEqual([])
})

test('환불할 수 없다는 응답을 받으면 환불 가능 수량을 다시 읽는다', async ({ page }) => {
  const { core } = await fakeCore(page, { orders: [order('PG-PAID', { status: 'PAID', items: [paid()] })], async on(route, call) {
    if (call.method !== 'POST') return false
    core.orders[0].items[0].refundableQuantity = 1
    await fail(route, 409, 'REFUND_NOT_ALLOWED', '환불할 수 없습니다. 환불 기간과 수량을 확인해 주세요.'); return true
  } })
  await login(page); await page.goto('/order-sheets/PG-PAID?refund=101')
  const panel = page.getByRole('region', { name: '환불 신청', exact: true })
  await panel.getByRole('button', { name: '환불 신청', exact: true }).click()
  await panel.getByRole('button', { name: '환불 신청하기' }).click()
  await expect(panel.getByText('환불할 수 없습니다. 환불 기간과 수량을 확인해 주세요.')).toBeVisible()
  await expect(panel.getByRole('group', { name: '수량', exact: true }).locator('output')).toHaveText('1')
})

test('처리 중 환불은 끝날 때까지 다시 조회해 주문 상태까지 새로 보여 준다', async ({ page }) => {
  const { core, sent } = await fakeCore(page, { orders: [order('PG-PAID', { status: 'PAID', items: [paid({ refundableQuantity: 0 })] })], refunds: [refund()] })
  await login(page); await page.clock.install(); await page.goto('/order-sheets/PG-PAID')
  await expect(page.getByText('환불 처리 중').first()).toBeVisible()
  core.refunds = [refund({ status: 'SUCCEEDED', completedAt: '2026-12-18T01:00:03Z' })]
  Object.assign(core.orders[0].items[0], { status: 'PARTIALLY_REFUNDED', refundedQuantity: 1, refundableQuantity: 2 })
  await page.clock.runFor(3100)
  await expect(page.getByText('부분 환불', { exact: true })).toBeVisible()
  await expect(page.getByText(/3개 \(1개 환불\)/)).toBeVisible()
  const lists = sent('GET', '/refunds').length
  await page.clock.runFor(15000); expect(sent('GET', '/refunds')).toHaveLength(lists)
})

test('환불 상세 직접 링크는 로그인 후 돌아와 주문 품목의 정보로 보여 주고, 없는 환불은 찾을 수 없다고 알린다', async ({ page }) => {
  await fakeCore(page, { orders: [order('PG-PAID', { status: 'PAID', items: [paid()] })], refunds: [refund({ status: 'SUCCEEDED', completedAt: '2026-12-18T01:00:03Z' })] })
  await page.goto('/payment-groups/PG-PAID/refunds/51')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/refunds\/51$/)
  await expect(page.getByRole('heading', { name: '환불 완료', exact: true })).toBeVisible()
  await expect(page.getByText('상품 1', { exact: true })).toBeVisible()
  await expect(page.getByText('흰색 / 1개')).toBeVisible()
  await expect(page.getByRole('link', { name: '주문 상세', exact: true })).toHaveAttribute('href', '/order-sheets/PG-PAID')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.goto('/payment-groups/PG-PAID/refunds/99')
  await expect(page.getByText('찾을 수 없어요', { exact: true })).toBeVisible()
})

test('판매자 환불 화면은 메뉴와 주소에 없다', async ({ page }) => {
  await page.route(/\/api\/(member|commercecore|catalog|notification)\//, route => {
    const path = new URL(route.request().url()).pathname
    if (path.includes('/auth/')) return ok(route, { accessToken: 'token', refreshToken: 'refresh' })
    if (path.endsWith('/members/me')) return ok(route, { memberId: 'seller', displayName: '판매자', email: 's@test.dev', roles: ['SELLER'] })
    if (path.endsWith('/unread-count')) return ok(route, { unreadCount: 0 })
    return ok(route, { items: [], page: 0, size: 20, totalElements: 0, totalPages: 0 })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('s@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login$/)
  await page.goto('/seller/coupons')
  const menu = page.getByRole('navigation', { name: '관리 메뉴' })
  await expect(menu.getByRole('link', { name: '쿠폰 관리' })).toBeVisible()
  await expect(menu.getByRole('link', { name: /환불/ })).toHaveCount(0)
})

test('환불 상세는 배송비가 포함된 환불에만 배송비 환불 줄을 보여 준다', async ({ page }) => {
  await fakeCore(page, { orders: [order('PG-PAID', { status: 'PAID', items: [paid()] })], refunds: [
    refund({ requestId: 51, status: 'SUCCEEDED', amount: 12000, shippingAmount: 3000, completedAt: '2026-12-18T01:00:03Z' }),
    refund({ requestId: 52, status: 'SUCCEEDED', completedAt: '2026-12-18T01:00:03Z' }),
  ] })
  await login(page)
  await page.goto('/payment-groups/PG-PAID/refunds/51')
  await expect(page.getByText('배송비 환불', { exact: true })).toBeVisible()
  await expect(page.getByText('3,000원', { exact: true })).toBeVisible()
  await page.goto('/payment-groups/PG-PAID/refunds/52')
  await expect(page.getByText('환불 금액', { exact: true })).toBeVisible()
  await expect(page.getByText('배송비 환불')).toHaveCount(0)
})
