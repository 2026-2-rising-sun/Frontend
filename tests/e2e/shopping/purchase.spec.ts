import { signUpBuyer } from '../support/buyer'
import { installAuthenticationDouble } from '../support/paymentAuthentication'
import { expect, login, test } from './fixture'

function required(key: string) {
  const value = process.env[key]
  if (!value) throw new Error(`격리 환경의 ${key} 값을 지정하세요.`)
  return value
}

test('일반 회원이 홈에서 상품을 골라 장바구니 결제를 마치고 주문 내역에서 확인한다', async ({
  page,
  request,
}, info) => {
  const productId = required('SHOPPING_E2E_PRODUCT_ID')
  const { email, password } = await signUpBuyer(request)
  const core = '/api/commercecore/v1'
  const response = (method: string, path: string) =>
    page.waitForResponse(
      (r) => r.request().method() === method && new URL(r.url()).pathname === path,
    )
  let approvalCount = 0
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname.endsWith('/payment/approval')
    )
      approvalCount++
  })
  await installAuthenticationDouble(page)

  await login(page, email, password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'BERRY ON 홈', exact: true }).click()
  const detail = response('GET', '/api/catalog/v1/products/' + productId)
  await page.locator(`a[href="/products/${productId}"]`).first().click()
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
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 45000,
  })
  await page.reload()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()
  expect(approvalCount).toBe(1)
  const history = response('GET', core + '/orders')
  await page
    .getByRole('link', { name: '마이페이지', exact: true })
    .filter({ visible: true })
    .first()
    .click()
  await page
    .getByRole('region', { name: '나의 쇼핑' })
    .getByRole('link', { name: /주문 내역/ })
    .click()
  const historyResult = await history
  expect(historyResult.status()).toBe(200)
  const { items } = await historyResult.json()
  const purchased = items.find(
    (row: { groupNumber: string }) => row.groupNumber === order.orderNumber,
  )
  expect(purchased).toMatchObject({ status: 'PAID', payableAmount: totalAmount })
  // 주문 내역 카드는 주문서 단위이고 "주문 상세"로 주문서 화면에 간다.
  await expect(page.getByRole('heading', { name: '주문 내역', exact: true })).toBeVisible()
  await expect(page.getByText('결제 완료', { exact: true }).first()).toBeVisible()
  await page
    .locator(`a[href="/order-sheets/${order.orderNumber}"]`)
    .filter({ hasText: '주문 상세' })
    .click()
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  await expect(page.getByText('결제가 완료되었어요', { exact: true })).toBeVisible()
  await info.attach('거래 검증 결과', {
    contentType: 'application/json',
    body: JSON.stringify(
      {
        productId,
        sheetNumber: order.orderNumber,
        orderNumber: purchased.orderNumber,
        totalAmount,
        finalStatus: purchased.status,
        approvalCount,
        checkoutHttpStatus: checkoutResult.status(),
        approvalHttpStatus: approvalResult.status(),
        authentication: 'PG_AUTH_DOUBLE',
      },
      null,
      2,
    ),
  })
})
