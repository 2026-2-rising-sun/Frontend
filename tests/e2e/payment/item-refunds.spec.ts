import { randomUUID } from 'node:crypto'
import type { APIRequestContext, Page } from '@playwright/test'
import { formatPrice } from '../../../src/lib/format'
import { login } from '../shopping/fixture'
import { bearer, claimCoupon, expect, test } from '../support/realServer'
import { signUpBuyer } from '../support/buyer'
import { ageApproval, skuAvailable } from '../support/localDb'
import { buyNow, pay, SAMPLE, SHIPPING } from '../support/orderSheet'
import { installAuthenticationDouble } from '../support/paymentAuthentication'

// #89 상품·수량 환불. 실제 Core·Payment·가짜 토스로 결제하고 Kafka 환불까지 기다린다. /api는 가로채지 않는다.
const core = '/api/commercecore/v1'

/** 새 구매자가 SAMPLE 상품 quantity개를 (쿠폰과 함께) 결제하고 주문 상세로 간다. */
async function paidOrder(page: Page, request: APIRequestContext, quantity: number, couponDiscount?: number) {
  const buyer = await signUpBuyer(request)
  const headers = await bearer(request, buyer.email, buyer.password)
  const couponId = couponDiscount ? await claimCoupon(request, await bearer(request, 'seller@local.test', 'seller'), headers, SAMPLE.skuId, couponDiscount) : undefined
  await installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-ok' })
  await login(page, buyer.email, buyer.password)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  const number = await buyNow(page, quantity)
  if (couponId) {
    await page.getByRole('combobox', { name: /쿠폰/ }).selectOption({ index: 1 })
    await expect(page.getByRole('region', { name: '결제 정보' }).getByText('쿠폰 할인')).toBeVisible()
  }
  const amount = quantity * SAMPLE.price - (couponDiscount ?? 0) + SHIPPING
  await pay(page, amount)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
  await page.getByRole('link', { name: '주문 상세 보기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  const order = async () => (await (await request.get(`${core}/orders/${number}`, { headers })).json()).data
  const refunds = async () => (await (await request.get(`${core}/orders/${number}/refunds`, { headers })).json()).data as { requestId: number; status: string; amount: number; shippingAmount?: number }[]
  return { number, headers, couponId, amount, order, refunds }
}

/** 환불 신청 창에서 quantity개를 골라 접수하고 접수 응답을 돌려준다. */
async function requestRefund(page: Page, number: string, quantity: number) {
  const panel = page.getByRole('region', { name: '환불 신청', exact: true })
  const stepper = panel.getByRole('group', { name: /환불 수량/ })
  while (Number(await stepper.getByRole('status').textContent()) > quantity) await stepper.getByRole('button', { name: '수량 줄이기' }).click()
  await panel.getByRole('button', { name: '환불 신청', exact: true }).click()
  await expect(panel.getByText('접수한 환불은 되돌릴 수 없어요.', { exact: false })).toBeVisible()
  const posted = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(`/orders/${number}/refunds`))
  await panel.getByRole('button', { name: '환불 신청하기', exact: true }).click()
  const response = await posted
  expect(response.ok(), await response.text()).toBe(true)
  expect(response.request().headers()['x-idempotency-key']).toBeTruthy()
  return (await response.json()).data as { requestId: number; amount: number }
}

test('쿠폰 주문 2개 → 1개 환불(쿠폰 안 돌아옴) → 남은 1개 환불(쿠폰 복원, 배송비 포함)', async ({ page, request }) => {
  test.setTimeout(180000)
  const order = await paidOrder(page, request, 2, 3000)
  const item = (await order.order()).items[0]
  const history = page.getByRole('region', { name: '환불 내역' })
  const couponStatus = async () => ((await (await request.get(`${core}/me/coupons?page=0&size=20`, { headers: order.headers })).json()).data as { couponId: string; status: string }[]).find(c => c.couponId === order.couponId)?.status

  // 1) 상품행 "환불 신청" → 신청 창(대상 미리 선택) → 수량 1. 안내와 함께 쿠폰은 그대로 사용됨
  await page.getByRole('button', { name: '환불 신청', exact: true }).first().click()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${order.number}\\?refund=${item.orderItemId}$`))
  const panel = page.getByRole('region', { name: '환불 신청', exact: true })
  await expect(panel.getByText('결제 후 7일 이내에 신청할 수 있어요.')).toBeVisible()
  await expect(panel.getByText('쿠폰을 쓴 품목의 수량을 모두 환불하면 쿠폰을 돌려드려요.')).toBeVisible()
  await expect(panel.getByRole('checkbox')).toBeChecked()
  const first = await requestRefund(page, order.number, 1)
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${order.number}$`))
  await expect(page.getByText(new RegExp(`환불을 (접수|완료)했어요. 환불 금액은 ${formatPrice(first.amount)}이에요.`))).toBeVisible()
  await expect(history.getByRole('article').filter({ hasText: '환불 완료' }).filter({ hasText: formatPrice(first.amount) })).toBeVisible({ timeout: 60000 })
  await expect(page.getByText(/2개 \(1개 환불\)/)).toBeVisible({ timeout: 30000 })
  expect((await order.order()).items[0]).toMatchObject({ status: 'PARTIALLY_REFUNDED', refundedQuantity: 1, refundableQuantity: 1 })
  expect(await couponStatus()).toBe('USED')
  expect((await order.refunds())[0].shippingAmount ?? 0).toBe(0)

  // 2) 남은 1개: 상품이 전부 환불되므로 배송비가 더해지고 쿠폰이 쿠폰함으로 돌아온다
  await page.getByRole('button', { name: '환불 신청', exact: true }).first().click()
  const last = await requestRefund(page, order.number, 1)
  await expect(history.getByRole('article').filter({ hasText: '환불 완료' }).filter({ hasText: formatPrice(last.amount) })).toBeVisible({ timeout: 60000 })
  await expect.poll(async () => (await order.order()).items[0].status, { timeout: 30000 }).toBe('REFUNDED')
  await expect.poll(couponStatus, { timeout: 30000 }).toBe('AVAILABLE')
  const all = await order.refunds()
  expect(all.find(r => r.requestId === last.requestId)?.shippingAmount).toBe(SHIPPING)
  expect(all.reduce((sum, r) => sum + r.amount, 0)).toBe(order.amount)

  // 3) 환불 상세: 두 번째 환불에만 배송비 줄이 있다
  await page.goto(`/payment-groups/${order.number}/refunds/${last.requestId}`)
  await expect(page.getByRole('heading', { name: '환불 상세', exact: true })).toBeVisible()
  await expect(page.getByText('배송비 환불').locator('..')).toContainText(formatPrice(SHIPPING))
  await page.goto(`/payment-groups/${order.number}/refunds/${first.requestId}`)
  await expect(page.getByRole('heading', { name: '환불 상세', exact: true })).toBeVisible()
  await expect(page.getByText('배송비 환불')).toHaveCount(0)

  // 4) 취소·환불 내역: 전체 환불 카드
  await page.goto('/orders/claims')
  const card = page.getByRole('listitem')
  await expect(card).toHaveCount(1)
  await expect(card.getByText('환불 완료', { exact: true })).toBeVisible()
})

test('결제 후 7일이 지난 주문은 환불 신청 버튼이 없고 재구매만 있다', async ({ page, request }) => {
  const order = await paidOrder(page, request, 1)
  await expect(page.getByRole('button', { name: '환불 신청', exact: true })).toBeVisible()
  // 이 테스트가 만든 주문의 결제 완료 시각만 8일 앞으로 옮긴다(로컬 DB).
  ageApproval(order.number, 8 * 24)
  await page.reload()
  await expect(page.getByRole('button', { name: '환불 신청', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '재구매', exact: true })).toBeVisible()
  expect((await order.order()).items[0].refundableQuantity).toBe(0)
  const late = await request.post(`${core}/orders/${order.number}/refunds`, {
    headers: { ...order.headers, 'X-Idempotency-Key': randomUUID() },
    data: { items: [{ orderItemId: (await order.order()).items[0].orderItemId, quantity: 1 }] },
  })
  expect(late.ok()).toBe(false)
})

test('서버: 다른 구매자의 주문 조회 404, 환불 수량 초과 거절, 환불 뒤 재고 복원', async ({ page, request }) => {
  test.setTimeout(180000)
  const order = await paidOrder(page, request, 1)
  const item = (await order.order()).items[0]
  const other = await signUpBuyer(request)
  const hidden = await request.get(`${core}/orders/${order.number}`, { headers: await bearer(request, other.email, other.password) })
  expect(hidden.status()).toBe(404)

  const stock = async () => skuAvailable(SAMPLE.skuId)
  const refund = (key: string, quantity: number) => request.post(`${core}/orders/${order.number}/refunds`, {
    headers: { ...order.headers, 'X-Idempotency-Key': key },
    data: { items: [{ orderItemId: item.orderItemId, quantity }] },
  })
  const tooMany = await refund(randomUUID(), 2)
  expect(tooMany.ok(), '환불 가능 수량보다 많이 요청').toBe(false)
  const before = await stock()
  const key = randomUUID()
  const created = await refund(key, 1)
  expect(created.ok(), await created.text()).toBe(true)
  const id = (await created.json()).data.requestId
  // 같은 키로 다시 보내면 같은 환불이다(멱등)
  const again = await refund(key, 1)
  expect(again.ok(), await again.text()).toBe(true)
  expect((await again.json()).data.requestId).toBe(id)
  await expect.poll(async () => (await order.refunds()).find(r => r.requestId === id)?.status, { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe('SUCCEEDED')
  // 다른 키로 이미 환불한 항목을 또 환불하면 거절된다
  expect((await refund(randomUUID(), 1)).ok()).toBe(false)
  await expect.poll(stock, { timeout: 60000, intervals: [2000, 3000] }).toBe(before + 1)
})
