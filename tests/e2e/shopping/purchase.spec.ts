import { signUpBuyer } from '../support/buyer'
import { pay, SAMPLE, SHIPPING } from '../support/orderSheet'
import { installAuthenticationDouble } from '../support/paymentAuthentication'
import { login } from './fixture'
import { expect, test } from '../support/realServer'

test('일반 회원이 검색해 상품을 장바구니에 담고 결제를 마친 뒤 주문 내역에서 확인한다', async ({ page, request }) => {
  const { email, password } = await signUpBuyer(request)
  const core = '/api/commercecore/v1'
  const response = (method: string, path: string) => page.waitForResponse(r =>
    r.request().method() === method && new URL(r.url()).pathname === path)
  let approvalCount = 0
  page.on('request', r => {
    if (r.method() === 'POST' && new URL(r.url()).pathname.endsWith('/approval')) approvalCount++
  })
  await installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-ok' })

  await login(page, email, password)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'BERRY ON 홈', exact: true }).click()
  await page.getByRole('searchbox', { name: '상품 검색' }).first().fill('수딩')
  await page.getByRole('searchbox', { name: '상품 검색' }).first().press('Enter')
  const detail = response('GET', `/api/catalog/v1/products/${SAMPLE.productId}`)
  await page.locator(`a[href="/products/${SAMPLE.productId}"]`).first().click()
  expect((await detail).status()).toBe(200)
  await page.getByRole('combobox').first().selectOption({ label: SAMPLE.option })
  const added = response('POST', core + '/cart/items')
  await page.getByRole('button', { name: '장바구니 담기' }).click()
  expect((await added).status()).toBeLessThan(300)
  await page.getByRole('link', { name: /^장바구니/ }).first().click()
  await expect(page.getByRole('heading', { name: '장바구니', level: 1 })).toBeVisible()
  const created = response('POST', core + '/orders')
  await page.getByRole('link', { name: '1개 주문하기' }).click()
  const result = await created
  expect(result.status()).toBeLessThan(300)
  const order = (await result.json()).data
  expect(order).toMatchObject({ status: 'DRAFT', totalAmount: SAMPLE.price, shippingFee: SHIPPING, paymentAmount: SAMPLE.price + SHIPPING })
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${order.orderNumber}$`))
  const checkout = response('POST', `${core}/orders/${order.orderNumber}/checkout`)
  const approval = response('POST', `${core}/orders/${order.orderNumber}/approval`)
  await pay(page, order.paymentAmount)
  expect((await checkout).ok()).toBe(true)
  expect((await approval).ok()).toBe(true)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 45000 })
  await page.reload()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()
  expect(approvalCount).toBe(1)
  // 장바구니의 주문 상품은 결제 뒤 비워진다
  const cart = page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === core + '/cart/items')
  await page.goto('/cart')
  expect((await (await cart).json()).data.items).toEqual([])

  const history = response('GET', core + '/orders')
  await page.goto('/account')
  await page.getByRole('navigation', { name: '마이페이지 메뉴' }).getByRole('link', { name: '주문 내역', exact: true }).click()
  const { items } = (await (await history).json()).data
  expect(items.find((row: { orderNumber: string }) => row.orderNumber === order.orderNumber)).toMatchObject({ status: 'PAID', paymentAmount: order.paymentAmount })
  await expect(page.getByRole('heading', { name: '주문 내역', exact: true })).toBeVisible()
  await expect(page.getByText('결제 완료', { exact: true }).first()).toBeVisible()
  await page.locator(`a[href="/order-sheets/${order.orderNumber}"]`).filter({ hasText: '주문 상세' }).click()
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '주문 상품 1개' })).toBeVisible()
})
