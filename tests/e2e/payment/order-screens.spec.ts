import type { APIRequestContext, Page } from '@playwright/test'
import type { SheetPayment } from '../../../src/domain/orderSheets'
import { expect, login, test } from '../shopping/fixture'
import { signUpBuyer } from '../support/buyer'
import { installAuthenticationDouble } from '../support/paymentAuthentication'

// #117 주문 내역·취소·환불 내역·마이페이지. 실제 Core·Payment·가짜 토스를 거치고 /api는 가로채지 않는다.
const core = '/api/commercecore/v1'

function productId() {
  const value = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!value) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  return value
}

/** 새 구매자로 로그인해 바로 구매 주문서(PENDING)를 만든다. */
async function pendingSheet(page: Page, request: APIRequestContext, paymentKeyPrefix?: string) {
  const buyer = await signUpBuyer(request)
  const login_ = await request.post('/api/member/v1/auth/login', { data: buyer })
  const headers = { Authorization: `Bearer ${(await login_.json()).data.accessToken}` }
  await installAuthenticationDouble(page, { paymentKeyPrefix })
  await login(page, buyer.email, buyer.password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto(`/checkout?productId=${productId()}&quantity=1`)
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/order-sheets'),
  )
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  const number: string = (await response.json()).order.orderNumber
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${number}$`))
  const server = async (): Promise<SheetPayment> =>
    (await (await request.get(`${core}/order-sheets/${number}`, { headers })).json()).payment
  return { number, server }
}

test('결제 대기 주문: 마이페이지 진행 중 주문 → 주문 내역 안내·카드 → 주문 취소 → 취소·환불 내역 "취소" 탭', async ({
  page,
  request,
}) => {
  const sheet = await pendingSheet(page, request)
  const sheetPath = `/order-sheets/${sheet.number}`

  // 마이페이지: 진행 중 주문 카드와 나의 쇼핑 메뉴 두 개
  await page.goto('/account')
  const active = page.getByRole('region', { name: '진행 중 주문' })
  await expect(active.getByText('결제 대기', { exact: true })).toBeVisible()
  await expect(active.getByRole('link', { name: '이어서 결제', exact: true })).toHaveAttribute(
    'href',
    sheetPath,
  )
  await expect(active.getByRole('button', { name: '주문 취소', exact: true })).toBeVisible()
  const shopping = page.getByRole('region', { name: '나의 쇼핑' })
  await expect(shopping.getByRole('link', { name: /주문 내역/ })).toHaveAttribute(
    'href',
    '/orders/lookup',
  )
  await expect(shopping.getByRole('link', { name: /취소·환불 내역/ })).toHaveAttribute(
    'href',
    '/orders/claims',
  )

  // 주문 내역: 맨 위 진행 중 결제 안내와 카드의 이어서 결제 / 주문 취소
  await shopping.getByRole('link', { name: /주문 내역/ }).click()
  await expect(page.getByRole('heading', { name: '주문 내역', exact: true })).toBeVisible()
  await expect(page.getByText('결제 중인 주문이 있어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '이어서 결제하기', exact: true })).toHaveAttribute(
    'href',
    sheetPath,
  )
  const card = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: /주문 상세/ }) })
  await expect(card).toHaveCount(1)
  await expect(card.getByText('결제 대기', { exact: true })).toBeVisible()
  await expect(card.getByRole('link', { name: '이어서 결제', exact: true })).toHaveAttribute(
    'href',
    sheetPath,
  )
  await card.getByRole('button', { name: '주문 취소', exact: true }).click()
  await expect(
    card.getByText('이 주문을 취소할까요? 취소한 주문은 되돌릴 수 없어요.'),
  ).toBeVisible()
  await card.getByRole('button', { name: '돌아가기', exact: true }).click()
  await expect(card.getByRole('link', { name: '이어서 결제', exact: true })).toBeVisible()
  await card.getByRole('button', { name: '주문 취소', exact: true }).click()
  const cancelled = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      new URL(r.url()).pathname.endsWith(`/order-sheets/${sheet.number}/cancel`),
  )
  await card.getByRole('button', { name: '주문 취소하기', exact: true }).click()
  expect((await cancelled).ok()).toBe(true)
  await expect(page.getByText('주문 내역이 없어요', { exact: true })).toBeVisible()
  await expect(page.getByText('결제 중인 주문이 있어요', { exact: true })).toHaveCount(0)
  expect((await sheet.server()).orderStatus).toBe('CANCELLED')

  // 취소·환불 내역 "취소" 탭에 "주문 취소", 탭은 주소에 남는다.
  await page.goto('/orders/claims')
  await expect(page.getByRole('heading', { name: '취소·환불 내역', exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '취소', exact: true }).click()
  await expect(page).toHaveURL(/\/orders\/claims\?tab=cancel$/)
  const claim = page.getByRole('listitem')
  await expect(claim).toHaveCount(1)
  await expect(claim.getByText('주문 취소', { exact: true })).toBeVisible()
  await expect(claim.getByRole('link', { name: '취소 상세', exact: true })).toHaveAttribute(
    'href',
    sheetPath,
  )
  await expect(claim.getByRole('link', { name: '재구매', exact: true })).toHaveAttribute(
    'href',
    `/products/${productId()}`,
  )
  await page.getByRole('tab', { name: '환불', exact: true }).click()
  await expect(page.getByText('환불한 주문이 없어요', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '전체', exact: true }).click()
  await expect(page).toHaveURL(/\/orders\/claims$/)
  await expect(page.getByRole('listitem')).toHaveCount(1)

  // 마이페이지 진행 중 주문은 비었다.
  await page.goto('/account')
  await expect(
    page.getByRole('region', { name: '진행 중 주문' }).getByText('진행 중인 주문이 없어요.'),
  ).toBeVisible()
})

test('결제 시도가 FAILED로 끝난 주문서는 돈이 오간 흔적이 없으면 주문 내역·취소·환불 내역에 보이지 않는다', async ({
  page,
  request,
}) => {
  test.setTimeout(120000)
  // Infra#122 가짜 토스: pk-mismatch는 승인 금액이 달라 주문서가 결제 실패로 끝난다.
  const sheet = await pendingSheet(page, request, 'pk-mismatch')
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  let final: SheetPayment | undefined
  await expect
    .poll(
      async () => {
        final = await sheet.server()
        return final.orderStatus
      },
      { timeout: 60000 },
    )
    .toBe('FAILED')
  test.info().annotations.push({
    type: 'final',
    description: `${final!.orderStatus}·${final!.paymentStatus}·compensation=${JSON.stringify(final!.compensation ?? null)}·refundStatus=${final!.refundStatus}`,
  })
  // 이 테스트는 결제 시도(돈이 오가지 않은 실패)만 다룬다.
  expect(final!.compensation ?? null).toBeNull()
  expect(final!.refundStatus).toBeNull()

  await page.goto('/orders/lookup')
  await expect(page.getByText('주문 내역이 없어요', { exact: true })).toBeVisible()
  for (const [path, empty] of [
    ['/orders/claims', '취소·환불 내역이 없어요'],
    ['/orders/claims?tab=cancel', '취소한 주문이 없어요'],
  ]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: '취소·환불 내역', exact: true })).toBeVisible()
    // 목록 응답에는 실패 주문이 있지만 카드로 그리지 않는다.
    await expect(page.getByRole('listitem')).toHaveCount(0)
    await expect(page.getByText(empty, { exact: true })).toBeVisible()
  }
  // 직접 열면 결제 실패 문구(‘실패’ 없이)로 보인다.
  await page.goto(`/order-sheets/${sheet.number}`)
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  await expect(
    page.getByText('결제가 완료되지 않아 주문이 취소되었어요', { exact: true }),
  ).toBeVisible()
})
