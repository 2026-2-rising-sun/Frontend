import { expect, type Page } from '@playwright/test'

// 새 주문서 흐름: 열린 주문서 화면(/checkout 또는 /checkout/cart)에서 주문서를 만들고 인증 대역으로 결제한다. /api는 가로채지 않는다.
export async function createSheet(page: Page, cart = false) {
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처', { exact: true }).fill('01012345678')
  await page
    .getByLabel(
      cart
        ? '상품별 주문과 통합 결제 금액을 확인했습니다'
        : '주문 내용을 확인했으며 결제에 동의합니다',
    )
    .check()
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/order-sheets'),
  )
  await page
    .getByRole('button', { name: cart ? '통합 주문 만들기' : '결제하기', exact: true })
    .click()
  const response = await created
  expect(response.status(), await response.text()).toBe(201)
  const number: string = (await response.json()).order.orderNumber
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${number}$`))
  return number
}

/** 주문서를 만들고 결제를 끝낸 뒤 주문 상세로 간다. 호출 전에 installAuthenticationDouble(page)로 인증 대역을 설치해야 한다. */
export async function payNewSheet(page: Page, cart = false) {
  const number = await createSheet(page, cart)
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  await page.getByRole('link', { name: '주문 상세 보기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  return number
}

/** 주문 상세 첫 상품의 남은 수량 전체를 환불 요청하고 응답 본문을 돌려준다. quantity는 그 상품의 주문 수량이며 요청 본문과 대조한다. */
export async function requestItemRefund(page: Page, amount: string, quantity = 1) {
  await page.getByRole('button', { name: '환불 요청', exact: true }).first().click()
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
  const refund = body.data ?? body
  // 요청 본문은 UI가 보낸 값 그대로다. 수량은 호출한 테스트가 아는 값, orderId는 UI에 보이지 않아 응답 대상으로 확인한다.
  expect(response.request().postDataJSON()).toEqual({
    items: [{ orderId: refund.targets[0].orderId, quantity }],
  })
  return refund
}
