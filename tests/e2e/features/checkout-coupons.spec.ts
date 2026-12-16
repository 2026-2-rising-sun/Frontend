import { waitForCatalogProduct } from '../support/catalog'
import { registerProduct } from '../support/product'
import { installAuthenticationDouble } from '../support/paymentAuthentication'
import { payNewSheet } from '../support/orderSheet'
import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const password = 'CouponTest123!'
async function token(request: APIRequestContext, email: string, secret: string) {
  const response = await request.post('/api/member/v1/auth/login', {
    data: { email, password: secret },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return { Authorization: `Bearer ${(await response.json()).data.accessToken}` }
}
async function signIn(page: Page, email: string, secret: string) {
  await page.goto('/login')
  await page.getByLabel(/아이디 또는 이메일|^이메일$/).fill(email)
  await page.getByLabel('비밀번호', { exact: true }).fill(secret)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login$/)
}
// 장바구니 주문은 Catalog를 거치지 않으므로 waitCatalog=false로 CDC 대기를 건너뛴다.
async function fixture(request: APIRequestContext, waitCatalog = true) {
  const seller = await token(request, 'seller@local.test', 'seller')
  const suffix = randomUUID().slice(0, 8)
  const name = `쿠폰 검증 ${suffix}`
  const { productId } = await registerProduct(request, seller, name, 3000, 10)
  const now = Date.now()
  const coupon = await request.post('/api/commercecore/v1/seller/coupons', {
    headers: seller,
    data: {
      name,
      fixedDiscount: 1000,
      issuanceLimit: 10,
      startsAt: new Date(now - 60000).toISOString(),
      endsAt: new Date(now + 7200000).toISOString(),
      expiresAt: new Date(now + 10800000).toISOString(),
      productIds: [productId],
    },
  })
  expect(coupon.ok(), await coupon.text()).toBeTruthy()
  if (waitCatalog) await waitForCatalogProduct(request, productId)
  return { name, productId, coupon: (await coupon.json()).data, seller }
}
async function newMember(request: APIRequestContext) {
  const email = `coupon-${randomUUID()}@local.test`
  const response = await request.post('/api/member/v1/auth/signup', {
    data: { email, password, displayName: '쿠폰 구매자' },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return { email, headers: await token(request, email, password) }
}
/** 쿠폰 할인이 결제 금액과 주문서에 반영됐는지 서버 주문서로 확인한다. */
async function expectCouponSheet(
  request: APIRequestContext,
  headers: Record<string, string>,
  number: string,
  couponId: string,
) {
  const response = await request.get(
    `/api/commercecore/v1/order-sheets/${encodeURIComponent(number)}`,
    { headers },
  )
  expect(response.ok(), await response.text()).toBeTruthy()
  const { order, payment } = await response.json()
  expect(payment.orderStatus).toBe('PAID')
  expect(payment.amount).toBe(2000)
  expect(order).toMatchObject({
    couponId,
    totalAmount: 3000,
    discountAmount: 1000,
    payableAmount: 2000,
  })
  expect(order.items).toHaveLength(1)
}
test('kind: 상품 쿠폰 표시, 쿠폰함 수령, 직접 주문 쿠폰 할인 결제를 실제 API로 확인한다', async ({
  page,
  request,
}) => {
  test.setTimeout(180000)
  const f = await fixture(request)
  const member = await newMember(request)
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/catalog/v1/products/${f.productId}/coupons`)
        if (!response.ok()) return false
        return (await response.json()).data.some(
          (coupon: { couponId: string }) => coupon.couponId === f.coupon.id,
        )
      },
      { timeout: 45000, intervals: [1000] },
    )
    .toBeTruthy()
  await page.goto(`/products/${f.productId}`)
  await expect(page.getByRole('region', { name: '상품 쿠폰' })).toContainText(f.name)
  await signIn(page, member.email, password)
  await page.goto('/coupons')
  await page.getByRole('button', { name: '받을 수 있는 쿠폰', exact: true }).click()
  // 발급 가능한 쿠폰 목록은 페이지로 나뉘며 기존 테스트 데이터가 남아 있을 수 있다.
  let targetPage = 0
  for (; targetPage < 100; targetPage++) {
    const response = await request.get(`/api/commercecore/v1/coupons?page=${targetPage}&size=20`, {
      headers: member.headers,
    })
    expect(response.ok()).toBeTruthy()
    const items = (await response.json()).data
    if (items.some((coupon: { id: string }) => coupon.id === f.coupon.id)) break
    expect(items.length).toBe(20)
  }
  expect(targetPage).toBeLessThan(100)
  for (let pageIndex = 0; pageIndex < targetPage; pageIndex++) {
    await page.getByRole('button', { name: '다음', exact: true }).click()
    await expect(page.getByText(`${pageIndex + 2} 페이지`, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '이전', exact: true })).toBeEnabled()
  }
  const card = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: f.name, exact: true }) })
  await card.getByRole('button', { name: '쿠폰 받기', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '쿠폰을 받았어요' })).toHaveText(
    '쿠폰을 받았어요. 내 쿠폰에서 확인하세요.',
  )
  await page.getByRole('button', { name: '내 쿠폰', exact: true }).click()
  await expect(card).toContainText('사용 가능')
  await installAuthenticationDouble(page)
  await page.goto(`/checkout?productId=${f.productId}&quantity=1`)
  await page.getByRole('combobox', { name: '사용할 보유 쿠폰' }).selectOption(f.coupon.id)
  // 새 결제 계약은 양수 금액만 받으므로 0원이 되지 않는 할인으로 확인한다.
  await expect(page.getByText('쿠폰 할인 -1,000원', { exact: true })).toBeVisible()
  await expect(page.getByRole('complementary').getByText('2,000원', { exact: true })).toBeVisible()
  const number = await payNewSheet(page)
  await expectCouponSheet(request, member.headers, number, f.coupon.id)
  await page.goto('/coupons')
  await expect(card).toContainText('사용 완료')
})
test('kind: 장바구니 주문서 쿠폰 재견적과 통합 결제가 서버 결과와 일치한다', async ({
  page,
  request,
}) => {
  test.setTimeout(120000)
  const f = await fixture(request, false)
  const member = await newMember(request)
  const claim = await request.post(`/api/commercecore/v1/coupons/${f.coupon.id}/claims`, {
    headers: member.headers,
  })
  expect(claim.ok(), await claim.text()).toBeTruthy()
  const cart = await request.post('/api/commercecore/v1/cart/items', {
    headers: member.headers,
    data: { productId: f.productId, quantity: 1 },
  })
  expect(cart.ok(), await cart.text()).toBeTruthy()
  const itemId = (await cart.json()).id
  await installAuthenticationDouble(page)
  await signIn(page, member.email, password)
  await page.goto(`/checkout/cart?itemIds=${itemId}`)
  await page.getByRole('combobox', { name: '사용할 보유 쿠폰' }).selectOption(f.coupon.id)
  await page.getByRole('combobox', { name: '쿠폰 적용 상품' }).selectOption({ label: f.name })
  await expect(page.getByText('쿠폰 할인 -1,000원', { exact: true })).toBeVisible()
  await expect(page.getByRole('complementary').getByText('2,000원', { exact: true })).toBeVisible()
  const number = await payNewSheet(page, true)
  await expectCouponSheet(request, member.headers, number, f.coupon.id)
})
