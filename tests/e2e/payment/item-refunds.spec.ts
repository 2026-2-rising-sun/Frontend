import { randomUUID } from 'node:crypto'
import type { APIRequestContext, Page } from '@playwright/test'
import { formatOrderDate } from '../../../src/lib/format'
import { expect, login, test } from '../shopping/fixture'
import { signUpBuyer } from '../support/buyer'
import { ageApproval } from '../support/localDb'
import { installAuthenticationDouble } from '../support/paymentAuthentication'

// #89 상품·수량 환불. 실제 Core·Payment·가짜 토스로 결제하고 Kafka 환불까지 기다린다. /api는 가로채지 않는다.
const core = '/api/commercecore/v1'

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

/** 새 구매자로 quantity개를 (쿠폰과 함께) 결제하고 주문 상세로 간다. */
async function paidSheet(
  page: Page,
  request: APIRequestContext,
  quantity: number,
  couponDiscount?: number,
) {
  const buyer = await signUpBuyer(request)
  const headers = await bearer(request, buyer.email, buyer.password)
  let couponId: string | undefined
  if (couponDiscount) {
    const seller = await bearer(request, 'seller@local.test', 'seller')
    const now = Date.now()
    const coupon = await request.post(`${core}/seller/coupons`, {
      headers: seller,
      data: {
        name: `e2e-89-${randomUUID().slice(0, 8)}`,
        fixedDiscount: couponDiscount,
        issuanceLimit: 1,
        startsAt: new Date(now - 60000).toISOString(),
        endsAt: new Date(now + 3600000).toISOString(),
        expiresAt: new Date(now + 7200000).toISOString(),
        productIds: [Number(productId())],
      },
    })
    expect(coupon.status(), await coupon.text()).toBe(201)
    couponId = (await coupon.json()).data.id as string
    const claim = await request.post(`${core}/coupons/${couponId}/claims`, { headers })
    expect(claim.ok(), await claim.text()).toBe(true)
  }
  await installAuthenticationDouble(page)
  await login(page, buyer.email, buyer.password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto(`/checkout?productId=${productId()}&quantity=${quantity}`)
  if (couponId)
    await page.getByRole('combobox', { name: '사용할 보유 쿠폰' }).selectOption(couponId)
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/order-sheets'),
  )
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  const view = await (await created).json()
  const number: string = view.order.orderNumber
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  await page.getByRole('link', { name: '주문 상세 보기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  const sheet = async () =>
    await (await request.get(`${core}/order-sheets/${number}`, { headers })).json()
  return { number, view, headers, couponId, sheet }
}

/** 환불 요청 펼침에서 확인까지 누르고, 환불 내역에 완료가 보일 때까지 기다린다. */
async function requestRefund(page: Page, amount: string) {
  await page
    .getByRole('region', { name: '환불 요청' })
    .getByRole('button', { name: '환불 요청', exact: true })
    .click()
  await expect(
    page.getByText(`선택한 상품 1개, 예상 ${amount}을 환불할까요? 확정된 환불은 되돌릴 수 없어요.`),
  ).toBeVisible()
  const posted = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      /\/payment-groups\/[^/]+\/refunds$/.test(new URL(r.url()).pathname),
  )
  await page.getByRole('button', { name: '환불 요청하기', exact: true }).click()
  const response = await posted
  expect(response.ok(), await response.text()).toBe(true)
  expect(response.request().headers()['idempotency-key']).toBeTruthy()
  const body = await response.json()
  return body.data ?? body
}

test('쿠폰 주문 2개 → 1개 환불(쿠폰 안 돌아옴) → 남은 1개 환불(쿠폰 복원), 환불 상세·취소·환불 내역', async ({
  page,
  request,
}) => {
  test.setTimeout(180000)
  const order = await paidSheet(page, request, 2, 3000)
  expect(order.view.order).toMatchObject({ discountAmount: 3000, payableAmount: 56980 })
  const item = order.view.order.items[0]
  const history = page.getByRole('region', { name: '환불 내역' })

  // 1. 상품행 "환불 요청" → 펼침(남은 수량 2를 골라 둠) → 수량 1
  // 주문 상세에서는 같은 화면에서 펼친다(목록 카드에서는 ?refund= 주소로 이동).
  await page.getByRole('button', { name: '환불 요청', exact: true }).first().click()
  await expect(page).toHaveURL(
    new RegExp(`/order-sheets/${order.number}\\?refund=${item.orderItemId}$`),
  )
  const panel = page.getByRole('region', { name: '환불 요청' })
  await expect(
    panel.getByText('결제 후 7일 이내에 요청할 수 있어요. 환불할 상품과 수량을 골라 주세요.'),
  ).toBeVisible()
  await expect(panel.getByText('쿠폰 할인을 뺀, 실제 결제한 금액이 환불돼요.')).toBeVisible()
  await expect(panel.getByRole('checkbox')).toBeChecked()
  await expect(panel.getByText('56,980원').first()).toBeVisible()
  await expect(panel.getByText('이번 환불이 완료되면 쿠폰이 돌아와요.')).toBeVisible()
  await panel.getByRole('button', { name: '수량 줄이기' }).click()
  await expect(panel.getByText('29,990원').first()).toBeVisible()
  await expect(panel.getByText('이번 환불로는 쿠폰이 돌아오지 않아요.')).toBeVisible()
  await expect(panel.getByText('최종 환불 금액은 요청할 때 확정돼요.')).toBeVisible()
  const first = await requestRefund(page, '29,990원')
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${order.number}$`))
  await expect(
    history.getByRole('article').filter({ hasText: '환불 완료' }).filter({ hasText: '29,990원' }),
  ).toBeVisible({ timeout: 60000 })
  await expect(page.getByText('일부 금액이 환불되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  await expect(page.getByText('2개 (1개 환불)', { exact: true })).toBeVisible()
  expect((await order.sheet()).payment.orderStatus).toBe('PARTIALLY_REFUNDED')

  // 취소·환불 내역 "환불" 탭: 부분 환불 카드와 환불 상세
  await page.goto('/orders/claims?tab=refund')
  const partialCard = page.getByRole('listitem').filter({ hasText: '부분 환불' })
  await expect(partialCard).toBeVisible()
  await expect(partialCard.getByText('2개 (1개 환불)', { exact: true })).toBeVisible()
  await expect(partialCard.getByRole('link', { name: '환불 상세', exact: true })).toBeVisible()
  await page.goto(`/order-sheets/${order.number}`)

  // 2. 남은 1개 → 26,990원, 쿠폰이 돌아온다는 안내 → 완료 뒤 쿠폰함으로 돌아옴
  await page.getByRole('button', { name: '환불 요청', exact: true }).first().click()
  await expect(panel.getByText('26,990원').first()).toBeVisible()
  await expect(panel.getByText('이번 환불이 완료되면 쿠폰이 돌아와요.')).toBeVisible()
  await requestRefund(page, '26,990원')
  await expect(
    history.getByRole('article').filter({ hasText: '환불 완료' }).filter({ hasText: '26,990원' }),
  ).toBeVisible({ timeout: 60000 })
  await expect(page.getByText('환불이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  await expect(page.getByText('사용한 쿠폰이 쿠폰함으로 돌아왔어요.', { exact: true })).toBeVisible(
    { timeout: 30000 },
  )
  await expect(page.getByRole('link', { name: '쿠폰함 보기', exact: true })).toHaveAttribute(
    'href',
    '/coupons',
  )
  expect((await order.sheet()).payment.orderStatus).toBe('REFUNDED')
  const coupons = await (
    await request.get(`${core}/me/coupons?page=0&size=20`, { headers: order.headers })
  ).json()
  const list = (coupons.data ?? coupons) as { couponId: string; status: string }[]
  expect(list.find((coupon) => coupon.couponId === order.couponId)?.status).toBe('AVAILABLE')

  // 3. 환불 상세(첫 환불): 신청일·주문번호·환불 상품·금액, 내부 번호 없음
  await page.goto(`/payment-groups/${order.number}/refunds/${first.id}`)
  await expect(page.getByRole('heading', { name: '환불 상세', exact: true })).toBeVisible()
  await expect(
    page.getByText(`${formatOrderDate(first.requestedAt)} 신청`, { exact: true }),
  ).toBeVisible()
  await expect(page.getByText(order.number, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '환불 상품 1개' })).toBeVisible()
  await expect(page.getByText(item.productName, { exact: true })).toBeVisible()
  await expect(page.getByText('29,990원').first()).toBeVisible()
  await expect(page.getByText(/결제 묶음|환불 번호/)).toHaveCount(0)
  await expect(page.getByRole('link', { name: '주문 상세', exact: true })).toHaveAttribute(
    'href',
    `/order-sheets/${order.number}`,
  )

  // 4. 취소·환불 내역 "환불" 탭: 환불 완료 카드와 환불 상세
  await page.goto('/orders/claims?tab=refund')
  const doneCard = page.getByRole('listitem').filter({ hasText: '환불 완료' })
  await expect(doneCard).toBeVisible()
  await expect(doneCard.getByRole('link', { name: '환불 상세', exact: true })).toBeVisible()
})

test('결제 후 7일이 지난 주문은 "환불 가능 기간이 지났어요"', async ({ page, request }) => {
  const order = await paidSheet(page, request, 1)
  await expect(page.getByRole('button', { name: '환불 요청', exact: true })).toBeVisible()
  // 이 테스트가 만든 주문서의 결제 승인 시각만 8일 앞으로 옮긴다(로컬 DB).
  ageApproval(order.number, 8 * 24)
  await page.reload()
  await expect(page.getByText('환불 가능 기간이 지났어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '환불 요청', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '재구매', exact: true })).toBeVisible()
})

test('서버: 다른 구매자의 환불 대상 조회 404, 같은 항목 중복 환불 409, 환불 뒤 재고 복원', async ({
  page,
  request,
}) => {
  test.setTimeout(180000)
  const order = await paidSheet(page, request, 1)
  const item = order.view.order.items[0]
  const other = await signUpBuyer(request)
  const hidden = await request.get(`${core}/payment-groups/${order.number}/refundable-targets`, {
    headers: await bearer(request, other.email, other.password),
  })
  expect(hidden.status()).toBe(404)

  const seller = await bearer(request, 'seller@local.test', 'seller')
  const sale = await request.get(`${core}/orders/checkout?productId=${productId()}&quantity=1`, {
    headers: seller,
  })
  expect(sale.ok(), await sale.text()).toBe(true)
  const quote = await sale.json()
  const salesId = (quote.data ?? quote).salesId as number
  const stock = async () => {
    const response = await request.get(`${core}/sales/${salesId}/stock`, { headers: seller })
    expect(response.ok(), await response.text()).toBe(true)
    const body = await response.json()
    return (body.data ?? body) as { available: number; reserved: number }
  }
  const before = await stock()

  const refund = (key: string) =>
    request.post(`${core}/payment-groups/${order.number}/refunds`, {
      headers: { ...order.headers, 'Idempotency-Key': key },
      data: { items: [{ orderId: item.orderItemId, quantity: 1 }] },
    })
  const created = await refund(randomUUID())
  expect(created.ok(), await created.text()).toBe(true)
  const body = await created.json()
  const id = (body.data ?? body).id
  const duplicate = await refund(randomUUID())
  expect(duplicate.status(), await duplicate.text()).toBe(409)

  await expect
    .poll(
      async () => {
        const state = await request.get(`${core}/payment-groups/${order.number}/refunds/${id}`, {
          headers: order.headers,
        })
        const body = await state.json()
        return (body.data ?? body).status
      },
      { timeout: 60000, intervals: [1000, 2000, 3000] },
    )
    .toBe('SUCCESS')
  await expect
    .poll(stock, { timeout: 30000 })
    .toMatchObject({ available: before.available + 1, reserved: before.reserved })
})
