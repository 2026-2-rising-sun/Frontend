import type { APIRequestContext, Page, Request } from '@playwright/test'
import { formatPrice } from '../../../src/lib/format'
import { login } from '../shopping/fixture'
import { bearer, claimCoupon, expect, test } from '../support/realServer'
import { signUpBuyer } from '../support/buyer'
import { buyNow, pay, SAMPLE, SHIPPING } from '../support/orderSheet'
import { installAuthenticationDouble, type AuthenticationOutcome } from '../support/paymentAuthentication'

// 실제 Core·Payment·가짜 토스를 거친다. 판정은 화면 문구와 서버 주문 조회(GET /orders/{n})를 함께 본다.
// 시나리오마다 새 구매자를 쓴다. 인증 대역은 결제창 대신 브라우저 인증만 대신하고 /api 는 가로채지 않는다.
const core = '/api/commercecore/v1'
const authDouble = 'http://127.0.0.1:57040/fixture/authentications'
const PAY = SAMPLE.price + SHIPPING
const isPath = (r: Request, method: string, suffix: string) => r.method() === method && new URL(r.url()).pathname.endsWith(suffix)

/** 새 구매자로 로그인해 바로 구매 주문서를 연다. 결제창(checkout)·승인 요청을 기록한다. */
async function openSheet(page: Page, request: APIRequestContext, options: { paymentKeyPrefix?: string; outcome?: AuthenticationOutcome; couponDiscount?: number } = {}) {
  const buyer = await signUpBuyer(request)
  const headers = await bearer(request, buyer.email, buyer.password)
  if (options.couponDiscount) await claimCoupon(request, await bearer(request, 'seller@local.test', 'seller'), headers, SAMPLE.skuId, options.couponDiscount)
  const approvals: Request[] = []
  const checkouts: Request[] = []
  page.on('request', r => {
    if (isPath(r, 'POST', '/approval')) approvals.push(r)
    if (isPath(r, 'POST', '/checkout')) checkouts.push(r)
  })
  await installAuthenticationDouble(page, { paymentKeyPrefix: options.paymentKeyPrefix, outcome: options.outcome })
  await login(page, buyer.email, buyer.password)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  const number = await buyNow(page)
  const server = async () => {
    const response = await request.get(`${core}/orders/${number}`, { headers })
    expect(response.status()).toBe(200)
    return (await response.json()).data
  }
  return { number, headers, approvals, checkouts, server }
}
const savedApprovalKeys = (page: Page, number: string) =>
  page.evaluate(n => Object.keys(sessionStorage).filter(k => k.includes(n)), number)

test('상품 상세 → 바로 구매 주문서 → 결제 → 완료 화면 → 주문 상세', async ({ page, request }) => {
  const sheet = await openSheet(page, request)
  await pay(page, PAY)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet.number}\\?completed=1$`))
  expect(await sheet.server()).toMatchObject({ status: 'PAID', paymentAmount: PAY, shippingFee: SHIPPING })
  expect(sheet.approvals).toHaveLength(1)
  // 새로고침해도 주소의 completed=1로 같은 완료 화면이다.
  await page.reload()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: '주문 상세 보기', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet.number}$`))
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '주문 상품 1개' })).toBeVisible()
  await expect(page.getByRole('link', { name: '재구매', exact: true })).toHaveAttribute('href', `/products/${SAMPLE.productId}`)
  await expect(page.getByText('배송비').locator('..')).toContainText(formatPrice(SHIPPING))
  await expect(page.getByText('주문번호').locator('..')).toContainText(sheet.number)
  await expect(page.getByRole('button', { name: /복사/ })).toHaveCount(0)
  expect(sheet.approvals).toHaveLength(1)
})

test('쿠폰 적용 주문서는 할인 후 금액으로 결제창·승인을 보내고 PAID가 된다', async ({ page, request }) => {
  const sheet = await openSheet(page, request, { couponDiscount: 1000 })
  await page.getByRole('combobox', { name: /쿠폰/ }).selectOption({ index: 1 })
  await expect(page.getByRole('region', { name: '결제 정보' }).getByText('쿠폰 할인').locator('..')).toContainText('-1,000원')
  const before = await sheet.server()
  expect(before).toMatchObject({ discountAmount: 1000, paymentAmount: PAY - 1000 })
  const checkout = page.waitForResponse(r => isPath(r.request(), 'POST', '/checkout'))
  await pay(page, PAY - 1000)
  expect(checkout && (await checkout).request().postDataJSON()).toEqual({ amount: PAY - 1000 })
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
  expect(sheet.approvals).toHaveLength(1)
  expect(await sheet.server()).toMatchObject({ status: 'PAID', paymentAmount: PAY - 1000, discountAmount: 1000 })
})

test('카드 거절은 인증 결과를 지우고, 새 결제창·새 승인 키로 다시 결제하면 PAID가 된다', async ({ page, request }) => {
  const sheet = await openSheet(page, request, { paymentKeyPrefix: 'pk-decline' })
  await pay(page, PAY)
  const declinedTitle = page.getByText('결제가 거절됐어요. 다시 결제해 주세요.', { exact: true })
  await expect(declinedTitle).toBeVisible()
  expect(await savedApprovalKeys(page, sheet.number)).toEqual([])
  await page.reload()
  await expect(page.getByRole('button', { name: /원 결제하기$/ })).toBeVisible()
  await expect(page.getByRole('button', { name: '결제 결과 다시 확인' })).toHaveCount(0)
  expect(await savedApprovalKeys(page, sheet.number)).toEqual([])
  expect((await sheet.server()).status).toBe('PENDING')

  await page.unroute(authDouble)
  await installAuthenticationDouble(page)
  await pay(page, PAY)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
  expect((await sheet.server()).status).toBe('PAID')
  expect(sheet.approvals).toHaveLength(2)
  expect(sheet.checkouts).toHaveLength(2)
  const [a, b] = sheet.approvals
  expect(a.postDataJSON().pgOrderId).not.toBe(b.postDataJSON().pgOrderId)
  expect(a.postDataJSON().paymentKey).not.toBe(b.postDataJSON().paymentKey)
})

test('결제 인증을 취소하면 승인 요청 없이 PENDING으로 남는다', async ({ page, request }) => {
  const sheet = await openSheet(page, request, { outcome: 'cancelled' })
  await pay(page, PAY)
  await expect(page.getByText('결제를 취소했어요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /원 결제하기$/ })).toBeVisible()
  expect(sheet.approvals).toHaveLength(0)
  expect((await sheet.server()).status).toBe('PENDING')
})

// Infra#122 가짜 토스: pk-slow(12초 지연 승인), pk-5xx(승인 500 뒤 조회로 승인 확인), pk-mismatch(금액 불일치 → 보상 취소).
for (const prefix of ['pk-slow', 'pk-5xx']) {
  test(`${prefix}: 결제 결과를 확인하는 동안 안내를 보이고 기다리다 PAID가 된다`, async ({ page, request }) => {
    test.setTimeout(120000)
    const sheet = await openSheet(page, request, { paymentKeyPrefix: prefix })
    const approval = page.waitForResponse(r => isPath(r.request(), 'POST', '/approval'), { timeout: 60000 })
    await pay(page, PAY)
    const accepted = await approval
    test.info().annotations.push({ type: 'approval', description: `${accepted.status()} ${await accepted.text()}` })
    expect(accepted.status()).toBe(200)
    expect((await accepted.json()).data).toMatchObject({ status: 'PROCESSING' })
    await expect(page.getByText('결제 결과를 확인하고 있어요', { exact: true })).toBeVisible()
    await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 90000 })
    expect(await sheet.server()).toMatchObject({ status: 'PAID', paymentAmount: PAY })
    expect(sheet.approvals).toHaveLength(1)
  })
}

test('pk-mismatch: 금액이 다르게 승인되면 결제 완료가 되지 않는다(결제 확인 중 또는 보상 뒤 취소·만료)', async ({ page, request }) => {
  test.setTimeout(120000)
  const sheet = await openSheet(page, request, { paymentKeyPrefix: 'pk-mismatch' })
  const approval = page.waitForResponse(r => isPath(r.request(), 'POST', '/approval'), { timeout: 60000 })
  await pay(page, PAY)
  const response = await approval
  test.info().annotations.push({ type: 'approval', description: `${response.status()} ${await response.text()}` })
  expect(response.status()).toBe(200)
  expect((await response.json()).data).toMatchObject({ status: 'PROCESSING' })
  // 승인은 일단 접수돼 서버는 결제 확인 중(PROCESSING)이다. 2026-12-19 환경에서는 계속 PROCESSING으로 남았다(보상 취소가 주문 상태를 바꾸지 않음).
  // Backend 가 보상 뒤 상태를 정리하게 되면 취소·만료로 바뀔 수 있어 그 상태도 받아들이고, 상태에 맞는 화면 문구를 단정한다.
  const notice: Record<string, string> = { PROCESSING: '결제 결과를 확인하고 있어요', CANCELLED: '주문이 취소되었어요', EXPIRED: '주문 기한이 지났어요' }
  let status = ''
  await expect.poll(async () => { status = (await sheet.server()).status; return status in notice }, { timeout: 30000, intervals: [1000] }).toBe(true)
  test.info().annotations.push({ type: 'final', description: status })
  await page.reload()
  await expect(page.getByText(notice[status], { exact: true })).toBeVisible()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toHaveCount(0)
  expect((await sheet.server()).status).not.toBe('PAID')
})
