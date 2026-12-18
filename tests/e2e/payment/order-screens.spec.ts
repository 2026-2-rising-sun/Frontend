import { randomUUID } from 'node:crypto'
import { formatPrice } from '../../../src/lib/format'
import { login } from '../shopping/fixture'
import { bearer, expect, test } from '../support/realServer'
import { signUpBuyer } from '../support/buyer'
import { buyNow, pay, SAMPLE, SHIPPING } from '../support/orderSheet'
import { installAuthenticationDouble } from '../support/paymentAuthentication'

// #117 주문 내역·취소·환불 내역·마이페이지. 실제 Core·Payment·가짜 토스를 거치고 /api는 가로채지 않는다.
// 결제 전 주문 취소 기능은 새 주문 계약에서 없어졌다(주문은 만료되거나 결제된다).
const core = '/api/commercecore/v1'
const PAY = SAMPLE.price + SHIPPING

test('결제 대기 주문: 마이페이지 최근 주문 → 주문 내역 카드의 이어서 결제, 취소·환불 내역에는 없음', async ({ page, request }) => {
  const buyer = await signUpBuyer(request)
  // 카드 거절로 주문을 결제 대기(PENDING)로 만든다.
  await installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-decline' })
  await login(page, buyer.email, buyer.password)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  const number = await buyNow(page)
  const sheetPath = `/order-sheets/${number}`
  await pay(page, PAY)
  await expect(page.getByText('결제가 거절됐어요. 다시 결제해 주세요.', { exact: true })).toBeVisible()

  await page.goto('/account')
  const recent = page.getByRole('region', { name: '최근 주문' })
  await expect(recent.getByRole('link', { name: /주문번호/ })).toHaveAttribute('href', sheetPath)
  await expect(recent).toContainText('결제 대기')
  await expect(recent).toContainText(formatPrice(PAY))
  await page.getByRole('navigation', { name: '마이페이지 메뉴' }).getByRole('link', { name: '주문 내역', exact: true }).click()
  await expect(page.getByRole('heading', { name: '주문 내역', exact: true })).toBeVisible()
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: /주문 상세/ }) })
  await expect(card).toHaveCount(1)
  await expect(card.getByRole('link', { name: /주문 상세/ })).toHaveAttribute('href', sheetPath)
  await expect(card.getByText('결제 대기', { exact: true })).toBeVisible()
  await card.getByRole('link', { name: '이어서 결제', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${sheetPath}$`))
  await expect(page.getByRole('button', { name: /원 결제하기$/ })).toBeVisible()

  // 환불한 주문만 보이는 취소·환불 내역에는 없다
  await page.goto('/orders/claims')
  await expect(page.getByRole('heading', { name: '취소·환불 내역', exact: true })).toBeVisible()
  await expect(page.getByText('취소·환불 내역이 없어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(0)
})

test('결제 완료 주문은 주문 내역 카드에서 주문 상세로 가고, 전체 환불하면 취소·환불 내역에 나타난다', async ({ page, request }) => {
  test.setTimeout(120000)
  const buyer = await signUpBuyer(request)
  const headers = await bearer(request, buyer.email, buyer.password)
  await installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-ok' })
  await login(page, buyer.email, buyer.password)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  const number = await buyNow(page)
  await pay(page, PAY)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })

  await page.goto('/orders/lookup')
  const card = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: /주문 상세/ }) })
  await expect(card).toHaveCount(1)
  await expect(card.getByText('결제 완료', { exact: true })).toBeVisible()
  await expect(card.getByRole('link', { name: '이어서 결제' })).toHaveCount(0)
  await expect(card.getByRole('link', { name: /주문 상세/ })).toHaveAttribute('href', `/order-sheets/${number}`)
  await page.goto('/orders/claims')
  await expect(page.getByText('취소·환불 내역이 없어요', { exact: true })).toBeVisible()

  const order = (await (await request.get(`${core}/orders/${number}`, { headers })).json()).data
  const refund = await request.post(`${core}/orders/${number}/refunds`, {
    headers: { ...headers, 'X-Idempotency-Key': randomUUID() },
    data: { items: [{ orderItemId: order.items[0].orderItemId, quantity: 1 }] },
  })
  expect(refund.status(), await refund.text()).toBeLessThan(300)
  await expect.poll(async () => (await (await request.get(`${core}/orders/${number}`, { headers })).json()).data.items[0].status, { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe('REFUNDED')

  await page.goto('/orders/claims')
  const claim = page.getByRole('listitem')
  await expect(claim).toHaveCount(1)
  await expect(claim.getByText('환불 완료', { exact: true })).toBeVisible()
  await expect(claim.getByRole('link', { name: /주문 상세/ })).toHaveAttribute('href', `/order-sheets/${number}`)
  await page.goto('/account')
  await expect(page.getByRole('region', { name: '최근 주문' })).toContainText('전체 환불')
})
