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

test('kind: 구매자 환불 상세를 실제 결제·환불 후 직접 링크로 조회한다', async ({ page, request }) => {
  test.setTimeout(120000)
  const f = await newProduct(request)
  const member = await newBuyer(request)
  const started = await request.patch(`/api/commercecore/v1/sales/${f.salesId}/status`, { headers: f.seller, data: { status: 'ON_SALE' } })
  expect(started.ok(), await started.text()).toBeTruthy()
  await installAuthenticationDouble(page)
  await signIn(page, member.email, buyerPassword)
  await page.goto(`/checkout?productId=${f.productId}&quantity=1`)
  const groupNumber = await payNewSheet(page)
  const refund = await requestItemRefund(page, '1,200원')
  await page.getByRole('region', { name: '환불 내역', exact: true }).getByRole('link', { name: '환불 상세 보기', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/refunds/${refund.id}$`))
  await expect(page.getByRole('heading', { name: '환불 상세', exact: true })).toBeVisible()
  // 환불 상세는 내부 환불 id를 접근성 이름에도 쓰지 않는다.
  const card = page.getByRole('main').getByRole('article')
  await expect(card).toContainText(f.name)
  await expect(card).toContainText('1,200원')
  await page.reload()
  await expect(card).toContainText(f.name)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const actual = await request.get(`/api/commercecore/v1/payment-groups/${groupNumber}/refunds/${refund.id}`, { headers: member.headers })
  expect(actual.ok(), await actual.text()).toBeTruthy()
  expect((await actual.json()).data.refundAmount).toBe(1200)
  const other = await newBuyer(request)
  const forbidden = await request.get(`/api/commercecore/v1/payment-groups/${groupNumber}/refunds/${refund.id}`, { headers: other.headers })
  expect([403, 404]).toContain(forbidden.status())
  await expect(page.getByText(/결제 묶음|환불 번호/)).toHaveCount(0)
  await page.getByRole('link', { name: '주문 상세', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${groupNumber}$`))
})
