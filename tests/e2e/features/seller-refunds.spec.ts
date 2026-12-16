import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { registerProduct } from '../support/product'
import { installAuthenticationDouble } from '../support/paymentAuthentication'
import { payNewSheet, requestItemRefund } from '../support/orderSheet'

const buyerPassword = 'RefundTest123!'
async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login')
  await page.getByLabel(/아이디 또는 이메일|^이메일$/).fill(email)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login$/)
}
async function token(request: APIRequestContext, email: string, password: string) {
  const response = await request.post('/api/member/v1/auth/login', { data: { email, password } })
  expect(response.ok(), await response.text()).toBeTruthy()
  return { Authorization: `Bearer ${(await response.json()).data.accessToken}` }
}
async function newBuyer(request: APIRequestContext) {
  const email = `refund-${randomUUID()}@local.test`
  const response = await request.post('/api/member/v1/auth/signup', {
    data: { email, password: buyerPassword, displayName: '환불 검증 구매자' },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return { email, headers: await token(request, email, buyerPassword) }
}
async function newProduct(request: APIRequestContext) {
  const seller = await token(request, 'seller@local.test', 'seller')
  const name = `판매·환불 검증 ${randomUUID().slice(0, 8)}`
  const { productId, salesId } = await registerProduct(request, seller, name, 1200, 7)
  return { seller, productId, salesId, name }
}

test('kind: 새 주문서를 결제하고 상품·수량 환불을 접수한 뒤 구매자 이력과 판매자 상세를 조회한다', async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(180000)
  const f = await newProduct(request)
  const member = await newBuyer(request)
  await installAuthenticationDouble(page)
  await signIn(page, member.email, buyerPassword)
  await page.goto(`/checkout?productId=${f.productId}&quantity=2`)
  const groupNumber = await payNewSheet(page)
  const refundRegion = page.getByRole('region', { name: '환불 내역', exact: true })
  await expect(refundRegion.getByText('환불 내역이 없어요', { exact: true })).toBeVisible()
  const refund = await requestItemRefund(page, '2,400원', 2)
  expect(refund.refundAmount).toBe(2400)
  expect(refund.targets).toHaveLength(1)
  expect(refund.targets[0]).toMatchObject({
    productId: f.productId,
    productName: f.name,
    quantity: 2,
    refundAmount: 2400,
  })
  expect(['PROCESSING', 'UNKNOWN', 'SUCCESS']).toContain(refund.status)
  const buyerRefund = page.getByRole('article', { name: `환불 ${refund.id}`, exact: true })
  await expect(buyerRefund).toContainText(f.name)
  await expect(buyerRefund).toContainText('2,400원')
  await page.reload()
  await expect(buyerRefund).toBeVisible()
  await expect(page.getByRole('button', { name: '환불 요청', exact: true })).toHaveCount(0)
  const history = await request.get(
    `/api/commercecore/v1/payment-groups/${encodeURIComponent(groupNumber)}/refunds`,
    { headers: member.headers },
  )
  expect(history.ok(), await history.text()).toBeTruthy()
  const persisted = (await history.json()).data.find(
    (item: { id: number }) => item.id === refund.id,
  )
  expect(persisted).toMatchObject({ id: refund.id, refundAmount: 2400 })
  // 분리된 Payment 결과가 Kafka를 거쳐 Core 환불·재고에 최종 반영되는지 확인한다.
  await expect
    .poll(
      async () => {
        const response = await request.get(
          `/api/commercecore/v1/payment-groups/${encodeURIComponent(groupNumber)}/refunds/${refund.id}`,
          { headers: member.headers },
        )
        expect(response.ok(), await response.text()).toBeTruthy()
        return (await response.json()).data.status
      },
      { timeout: 60000 },
    )
    .toBe('SUCCESS')
  const stock = await request.get(`/api/commercecore/v1/sales/${f.salesId}/stock`, {
    headers: f.seller,
  })
  expect(stock.ok(), await stock.text()).toBeTruthy()
  expect(await stock.json()).toMatchObject({ available: 7, reserved: 0 })

  const sellerContext = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    viewport: { width: 390, height: 844 },
  })
  try {
    const sellerPage = await sellerContext.newPage()
    await signIn(sellerPage, 'seller@local.test', 'seller')
    await sellerPage.goto('/seller/refunds')
    const sellerRefund = sellerPage.getByRole('article', { name: `환불 ${refund.id}`, exact: true })
    await expect(sellerRefund).toContainText(f.name)
    await expect(sellerRefund).toContainText('2,400원')
    await sellerRefund
      .locator('..')
      .getByRole('link', { name: '환불 상세 보기', exact: true })
      .click()
    await expect(sellerPage).toHaveURL(new RegExp(`/seller/refunds/${refund.id}$`))
    await expect(sellerPage.getByRole('heading', { name: '환불 상세', exact: true })).toBeVisible()
    await expect(
      sellerPage.getByRole('article', { name: `환불 ${refund.id}`, exact: true }),
    ).toContainText(f.name)
    await expect
      .poll(() =>
        sellerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      )
      .toBeTruthy()
  } finally {
    await sellerContext.close()
  }
})
