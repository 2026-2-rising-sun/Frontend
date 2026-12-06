import { randomUUID } from 'node:crypto'
import { expect, login, test } from './fixture'

function required(key: string) {
  const value = process.env[key]
  if (!value) throw new Error(`격리 환경의 ${key} 값을 지정하세요.`)
  return value
}

test('일반 회원이 홈에서 상품을 골라 장바구니 결제를 마치고 내 주문에서 확인한다', async ({ page }, info) => {
  const productId = required('SHOPPING_E2E_PRODUCT_ID')
  const email = required('SHOPPING_E2E_EMAIL')
  const password = required('SHOPPING_E2E_PASSWORD')
  const core = '/api/commercecore/v1'
  const response = (method: string, path: string) => page.waitForResponse(r =>
    r.request().method() === method && new URL(r.url()).pathname === path)
  let approvalCount = 0
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/payment/approval')) approvalCount++
  })
  await page.route('http://127.0.0.1:57040/fixture/authentications', route => {
    const { pgOrderId, amount } = route.request().postDataJSON()
    return route.fulfill({ json: { label: 'PG_AUTH_DOUBLE', outcome: 'authenticated', paymentKey: 'shopping-' + randomUUID(), orderId: pgOrderId, amount } })
  })

  await login(page, email, password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'ShoppingLive 홈' }).click()
  const detail = response('GET', '/api/catalog/v1/products/' + productId)
  await page.locator(`#products a[href="/products/${productId}"]`).click()
  expect((await detail).status()).toBe(200)
  const added = response('POST', core + '/cart/items')
  await page.getByRole('button', { name: '장바구니 담기' }).click()
  expect((await added).status()).toBe(201)
  await page.getByRole('link', { name: '장바구니', exact: true }).first().click()
  const quote = response('POST', core + '/cart/checkout')
  await page.getByRole('link', { name: '선택 상품 주문' }).click()
  const quoted = await quote
  expect(quoted.status()).toBe(200)
  const { totalAmount } = await quoted.json()
  expect(totalAmount).toBeGreaterThan(0)
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('상품별 주문과 통합 결제 금액을 확인했습니다').check()
  const created = response('POST', core + '/order-sheets')
  await page.getByRole('button', { name: '통합 주문 만들기' }).click()
  const result = await created
  expect(result.status()).toBe(201)
  const { order, payment } = await result.json()
  expect(order.payableAmount).toBe(totalAmount)
  expect(payment.orderStatus).toBe('PENDING')
  const sheet = core + '/order-sheets/' + order.orderNumber
  const checkout = response('POST', sheet + '/payment/checkouts')
  const approval = response('POST', sheet + '/payment/approval')
  await page.getByRole('button', { name: '결제 인증하기' }).click()
  const checkoutResult = await checkout
  const approvalResult = await approval
  expect(checkoutResult.ok()).toBe(true)
  expect(approvalResult.ok()).toBe(true)
  await expect(page.getByText('결제가 완료되었어요', { exact: true })).toBeVisible({ timeout: 45000 })
  await page.reload()
  await expect(page.getByText('결제가 완료되었어요', { exact: true })).toBeVisible()
  expect(approvalCount).toBe(1)
  const history = response('GET', core + '/orders')
  await page.getByRole('link', { name: '내 주문', exact: true }).filter({ visible: true }).first().click()
  const historyResult = await history
  expect(historyResult.status()).toBe(200)
  const { items } = await historyResult.json()
  const purchased = items.find((row: { groupNumber: string }) => row.groupNumber === order.orderNumber)
  expect(purchased).toMatchObject({ status: 'PAID', payableAmount: totalAmount })
  const lookup = response('GET', core + '/orders/' + purchased.orderNumber)
  await page.locator(`a[href="/orders/${purchased.orderNumber}"]`).click()
  const found = await lookup
  expect(found.status()).toBe(200)
  expect(await found.json()).toMatchObject({ orderNumber: purchased.orderNumber, status: 'PAID', payableAmount: totalAmount })
  await expect(page.getByRole('heading', { name: '주문 결과' })).toBeVisible()
  await info.attach('거래 검증 결과', {
    contentType: 'application/json',
    body: JSON.stringify({
      productId, sheetNumber: order.orderNumber, orderNumber: purchased.orderNumber,
      totalAmount, finalStatus: purchased.status, approvalCount,
      checkoutHttpStatus: checkoutResult.status(), approvalHttpStatus: approvalResult.status(),
      authentication: 'PG_AUTH_DOUBLE',
    }, null, 2),
  })
})
