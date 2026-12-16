import { randomUUID } from 'node:crypto'
import type { APIRequestContext, Page, Request } from '@playwright/test'
import { sheetMessage, type SheetPayment } from '../../../src/domain/orderSheets'
import { expect, login, test } from '../shopping/fixture'
import { signUpBuyer } from '../support/buyer'
import {
  installAuthenticationDouble,
  type AuthenticationOutcome,
} from '../support/paymentAuthentication'

// 실제 Core·Payment·가짜 토스를 거친다. 판정은 화면 문구와 서버 주문서 조회(GET /order-sheets/{n})를 함께 본다.
// 시나리오마다 새 구매자를 쓴다(구매자당 진행 중 주문 1건).
const core = '/api/commercecore/v1'
const authDouble = 'http://127.0.0.1:57040/fixture/authentications'

function productId() {
  const value = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!value) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  return value
}
async function bearer(request: APIRequestContext, email: string, password: string) {
  const response = await request.post('/api/member/v1/auth/login', { data: { email, password } })
  expect(response.ok(), '로그인').toBe(true)
  return { Authorization: `Bearer ${(await response.json()).data.accessToken}` }
}
const isPath = (r: Request, method: string, suffix: string) =>
  r.method() === method && new URL(r.url()).pathname.endsWith(suffix)

/** 새 구매자로 로그인해 바로 구매 주문서를 만든다. 승인·결제창 요청을 기록한다. */
async function openSheet(
  page: Page,
  request: APIRequestContext,
  options: {
    paymentKeyPrefix?: string
    outcome?: AuthenticationOutcome
    fromDetail?: boolean
    couponId?: string
    buyer?: { email: string; password: string }
  } = {},
) {
  const buyer = options.buyer ?? (await signUpBuyer(request))
  const headers = await bearer(request, buyer.email, buyer.password)
  const approvals: Request[] = []
  const checkouts: Request[] = []
  page.on('request', (r) => {
    if (isPath(r, 'POST', '/payment/approval')) approvals.push(r)
    if (isPath(r, 'POST', '/payment/checkouts')) checkouts.push(r)
  })
  await installAuthenticationDouble(page, {
    paymentKeyPrefix: options.paymentKeyPrefix,
    outcome: options.outcome,
  })
  await login(page, buyer.email, buyer.password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  if (options.fromDetail) {
    await page.goto(`/products/${productId()}`)
    await page.getByRole('link', { name: '바로 구매', exact: true }).click()
  } else await page.goto(`/checkout?productId=${productId()}&quantity=1`)
  if (options.couponId) {
    await page.getByRole('combobox', { name: '사용할 보유 쿠폰' }).selectOption(options.couponId)
  }
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const created = page.waitForResponse((r) => isPath(r.request(), 'POST', '/order-sheets'))
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  const result = await created
  expect(result.status()).toBe(201)
  const view = await result.json()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${view.order.orderNumber}$`))
  const number: string = view.order.orderNumber
  const server = async (): Promise<SheetPayment> => {
    const response = await request.get(`${core}/order-sheets/${encodeURIComponent(number)}`, {
      headers,
    })
    expect(response.status()).toBe(200)
    const body = await response.json()
    return (body.data ?? body).payment // 주문서 API는 envelope 없이 응답한다
  }
  return { number, view, headers, approvals, checkouts, server }
}
const authenticate = (page: Page) =>
  page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
const approvalResponse = (page: Page) =>
  page.waitForResponse((r) => isPath(r.request(), 'POST', '/payment/approval'))
const savedApprovalKeys = (page: Page, number: string) =>
  page.evaluate(
    (n) =>
      Object.keys(sessionStorage).filter(
        (k) => k.endsWith(`:${n}:approval`) || k.endsWith(`:sheet-approval:${n}`),
      ),
    number,
  )

test('상품 상세 → 바로 구매 주문서 → 결제 인증 → 완료 화면 → 주문 상세', async ({
  page,
  request,
}) => {
  const sheet = await openSheet(page, request, { fromDetail: true })
  await authenticate(page)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet.number}\\?completed=1$`))
  // 완료 화면은 큰 제목이 상태를 말하므로 상태 줄이 없다.
  await expect(page.getByText('결제가 완료되었어요', { exact: true })).toHaveCount(0)
  expect(await sheet.server()).toMatchObject({
    orderStatus: 'PAID',
    paymentStatus: 'APPROVED',
    pgProvider: 'TOSS',
  })
  expect(sheet.approvals).toHaveLength(1)
  // 새로고침해도 주소의 completed=1로 같은 완료 화면이다.
  await page.reload()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: '주문 상세 보기', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet.number}$`))
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  await expect(page.getByText('결제가 완료되었어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '주문 상품 1개' })).toBeVisible()
  await expect(page.getByRole('link', { name: '재구매', exact: true })).toHaveAttribute(
    'href',
    `/products/${productId()}`,
  )
  const footer = page.locator('footer').filter({ hasText: '주문번호' })
  await expect(footer).toContainText(sheet.number)
  await expect(page.getByRole('button', { name: /복사/ })).toHaveCount(0)
  expect(sheet.approvals).toHaveLength(1)
})

test('쿠폰 적용 주문서는 할인 후 금액으로 결제창·승인을 보내고 PAID가 된다', async ({
  page,
  request,
}) => {
  const seller = await bearer(request, 'seller@local.test', 'seller')
  const now = Date.now()
  const coupon = await request.post(`${core}/seller/coupons`, {
    headers: seller,
    data: {
      name: `e2e-109-${randomUUID().slice(0, 8)}`,
      fixedDiscount: 1000,
      issuanceLimit: 1,
      startsAt: new Date(now - 60000).toISOString(),
      endsAt: new Date(now + 3600000).toISOString(),
      expiresAt: new Date(now + 7200000).toISOString(),
      productIds: [Number(productId())],
    },
  })
  expect(coupon.status(), await coupon.text()).toBe(201)
  const couponId: string = (await coupon.json()).data.id
  const buyer = await signUpBuyer(request)
  const claim = await request.post(`${core}/coupons/${couponId}/claims`, {
    headers: await bearer(request, buyer.email, buyer.password),
  })
  expect(claim.ok(), await claim.text()).toBe(true)

  const sheet = await openSheet(page, request, { buyer, couponId })
  const { order } = sheet.view
  expect(order).toMatchObject({
    couponId,
    discountAmount: 1000,
    payableAmount: order.totalAmount - 1000,
  })
  const checkout = page.waitForResponse((r) => isPath(r.request(), 'POST', '/payment/checkouts'))
  await authenticate(page)
  expect((await (await checkout).json()).amount).toBe(order.payableAmount)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  expect(sheet.approvals[0].postDataJSON().amount).toBe(order.payableAmount)
  expect(await sheet.server()).toMatchObject({
    orderStatus: 'PAID',
    paymentStatus: 'APPROVED',
    amount: order.payableAmount,
  })
})

test('카드 거절은 인증 결과를 지우고, 새 결제창·새 승인 키로 다시 결제하면 PAID가 된다', async ({
  page,
  request,
}) => {
  const sheet = await openSheet(page, request, { paymentKeyPrefix: 'pk-decline' })
  const first = approvalResponse(page)
  await authenticate(page)
  expect(await (await first).json()).toMatchObject({
    orderStatus: 'PENDING',
    paymentStatus: 'DECLINED',
    pgOrderId: null,
    pgProvider: null,
  })
  const declinedTitle = page.getByText('카드 승인이 거절됐어요. 다시 결제해 주세요.', {
    exact: true,
  })
  await expect(declinedTitle).toBeVisible()
  await expect(page.getByRole('button', { name: '같은 인증 결과로 승인 다시 확인' })).toHaveCount(0)
  expect(await savedApprovalKeys(page, sheet.number)).toEqual([])
  await page.reload()
  await expect(declinedTitle).toBeVisible()
  await expect(page.getByRole('button', { name: '같은 인증 결과로 승인 다시 확인' })).toHaveCount(0)
  expect(await savedApprovalKeys(page, sheet.number)).toEqual([])
  expect(await sheet.server()).toMatchObject({ orderStatus: 'PENDING', paymentStatus: 'DECLINED' })

  await page.unroute(authDouble)
  await installAuthenticationDouble(page)
  await authenticate(page)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  expect(await sheet.server()).toMatchObject({ orderStatus: 'PAID', paymentStatus: 'APPROVED' })
  expect(sheet.approvals).toHaveLength(2)
  expect(sheet.checkouts).toHaveLength(2)
  const [a, b] = sheet.approvals
  expect(a.headers()['x-idempotency-key']).not.toBe(b.headers()['x-idempotency-key'])
  expect(a.postDataJSON().pgOrderId).not.toBe(b.postDataJSON().pgOrderId)
})

test('결제 인증을 취소하면 승인 요청 없이 PENDING으로 남는다', async ({ page, request }) => {
  const sheet = await openSheet(page, request, { outcome: 'cancelled' })
  await authenticate(page)
  await expect(
    page.getByText('결제 인증을 취소했어요. 아직 승인 요청은 보내지 않았어요.'),
  ).toBeVisible()
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()
  expect(sheet.approvals).toHaveLength(0)
  expect((await sheet.server()).orderStatus).toBe('PENDING')
})

test('결제 전 주문 취소는 CANCELLED가 된다', async ({ page, request }) => {
  const sheet = await openSheet(page, request)
  await page.getByRole('button', { name: '주문 취소', exact: true }).click()
  await expect(page.getByText('주문이 취소되었어요', { exact: true })).toBeVisible()
  expect((await sheet.server()).orderStatus).toBe('CANCELLED')
  expect(sheet.approvals).toHaveLength(0)
})

// Infra#122 가짜 토스: pk-slow(12초 지연 승인), pk-5xx(승인 500 뒤 조회로 승인 확인), pk-mismatch(금액 불일치 → 보상 취소).
for (const prefix of ['pk-slow', 'pk-5xx']) {
  test(`${prefix}: 결과 확인 중으로 기다리다 PAID가 된다`, async ({ page, request }) => {
    test.setTimeout(120000)
    const sheet = await openSheet(page, request, { paymentKeyPrefix: prefix })
    const approval = approvalResponse(page)
    await authenticate(page)
    const accepted = await approval
    expect(accepted.status()).toBe(202)
    expect((await accepted.json()).orderStatus).toBe('PROCESSING')
    await expect(page.getByText('결제 결과를 확인하고 있어요', { exact: true })).toBeVisible()
    await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
      timeout: 60000,
    })
    expect(await sheet.server()).toMatchObject({ orderStatus: 'PAID', paymentStatus: 'APPROVED' })
    expect(sheet.approvals).toHaveLength(1)
  })
}

test('pk-mismatch: 금액이 다르게 승인되면 서버 최종 상태와 같은 문구를 보여 준다', async ({
  page,
  request,
}) => {
  test.setTimeout(120000)
  const sheet = await openSheet(page, request, { paymentKeyPrefix: 'pk-mismatch' })
  await authenticate(page)
  let final: SheetPayment | undefined
  await expect
    .poll(
      async () => {
        final = await sheet.server()
        return ['PENDING', 'PROCESSING', 'CANCEL_PENDING', 'COMPENSATION_PENDING'].includes(
          final.orderStatus,
        )
      },
      { timeout: 60000 },
    )
    .toBe(false)
  expect(final!.orderStatus).not.toBe('PAID')
  await expect(page.getByText(sheetMessage(final!), { exact: true })).toBeVisible({
    timeout: 30000,
  })
  test.info().annotations.push({
    type: 'final',
    description: `${final!.orderStatus}·${final!.paymentStatus}·${final!.pgProvider}`,
  })
})
