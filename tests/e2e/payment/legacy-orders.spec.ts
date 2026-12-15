import type { APIRequestContext, Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { expect, login, test } from '../shopping/fixture'
import { signUpBuyer } from '../support/buyer'
import { installAuthenticationDouble } from '../support/paymentAuthentication'

// 옛 주문 API(POST /orders)는 Backend에 남아 있지만 옛 결제 API(/payments)는 삭제됐다(#110).
// 옛 주문 상세·결제 묶음 화면은 조회·취소만 하고 삭제된 결제 API를 부르지 않는다.
const core = '/api/commercecore/v1'

async function buyer(request: APIRequestContext) {
  const { email, password } = await signUpBuyer(request)
  const login = await request.post('/api/member/v1/auth/login', { data: { email, password } })
  expect(login.ok()).toBe(true)
  return {
    email,
    password,
    headers: { Authorization: `Bearer ${(await login.json()).data.accessToken}` },
  }
}
function watch(page: Page) {
  const legacyPayments: string[] = []
  const notFound: string[] = []
  page.on('request', r => {
    const path = new URL(r.url()).pathname
    const isLegacyPayment = path.startsWith('/api/') && /\/payments(\/|$)/.test(path)
    if (isLegacyPayment) legacyPayments.push(`${r.method()} ${path}`)
  })
  page.on('response', r => {
    const path = new URL(r.url()).pathname
    const isApiNotFound = path.startsWith('/api/') && r.status() === 404
    if (isApiNotFound) notFound.push(`${r.request().method()} ${path}`)
  })
  return { legacyPayments, notFound }
}

test('옛 단건 주문과 결제 묶음 화면은 결제 버튼 없이 안내·취소만 보여 주고 /payments 요청·404가 없다', async ({ page, request }) => {
  const productId = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!productId) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  const member = await buyer(request)
  const price = (await (await request.get(`/api/catalog/v1/products/${productId}`)).json())
    .data.price
  const created = await request.post(`${core}/orders`, {
    headers: { ...member.headers, 'X-Idempotency-Key': randomUUID() },
    data: {
      productId: Number(productId),
      quantity: 1,
      buyerName: 'e2e 구매자',
      buyerPhone: '01012345678',
      expectedTotalAmount: price,
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const legacy = await created.json()
  expect(legacy).toMatchObject({ status: 'PENDING_PAYMENT' })
  expect(legacy.groupNumber).toBeTruthy()
  const seen = watch(page)

  await login(page, member.email, member.password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto(`/orders/${legacy.orderNumber}`)
  await expect(page.getByText(/이 주문은 예전 결제 방식이라 결제할 수 없어요/)).toBeVisible()
  await expect(page.getByRole('button', { name: '결제하기', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: '통합 결제 확인', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/payment-groups/${legacy.groupNumber}$`))
  await expect(page.getByText('예전 방식 주문이라 결제할 수 없어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '통합 결제하기', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '전체 주문 취소', exact: true }).click()
  await expect(page.getByText('주문이 취소되었어요', { exact: true })).toBeVisible()
  const group = await request.get(`${core}/payment-groups/${legacy.groupNumber}`, {
    headers: member.headers,
  })
  expect((await group.json()).status).toBe('CANCELLED')
  expect(seen.legacyPayments).toEqual([])
  expect(seen.notFound).toEqual([])
})

test('새 주문서로 만든 결제 전 주문은 내 주문 목록·상세에서 주문서 결제로 안내한다', async ({ page, request }) => {
  const productId = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!productId) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  const member = await buyer(request)
  await login(page, member.email, member.password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto(`/checkout?productId=${productId}&quantity=1`)
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const created = page.waitForResponse(
    r => r.request().method() === 'POST' && new URL(r.url()).pathname === `${core}/order-sheets`,
  )
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  const sheet = (await (await created).json()).order.orderNumber
  const orders = await (await request.get(`${core}/orders`, { headers: member.headers })).json()
  const item = orders.items.find((row: { groupNumber: string }) => row.groupNumber === sheet)
  expect(item).toMatchObject({ status: 'PENDING_PAYMENT' })
  const seen = watch(page)

  // 내 주문 목록: 진행 중 주문서 행은 결제 묶음(이 번호로는 404) 대신 주문서로 연결한다.
  await page.goto('/orders/lookup')
  await expect(page.getByRole('link', { name: '주문서에서 결제하기', exact: true }))
    .toHaveAttribute('href', `/order-sheets/${sheet}`)
  await expect(page.getByRole('link', { name: '통합 결제 결과 확인', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: '주문서에서 결제하기', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet}$`))
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()
  await expect(page.getByText(/예전 결제 방식|예전 방식 주문/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '전체 주문 취소', exact: true })).toHaveCount(0)

  await page.goto(`/orders/${item.orderNumber}`)
  await expect(page.getByText('주문서에서 결제를 진행해 주세요.')).toBeVisible()
  await expect(page.getByText(/예전 결제 방식/)).toHaveCount(0)
  await page.getByRole('link', { name: '주문서에서 결제하기', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet}$`))
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '주문 취소', exact: true }).click()
  await expect(page.getByText('주문이 취소되었어요', { exact: true })).toBeVisible()
  const server = await (
    await request.get(`${core}/order-sheets/${sheet}`, { headers: member.headers })
  ).json()
  expect(server.payment.orderStatus).toBe('CANCELLED')
  expect(seen.legacyPayments).toEqual([])
  expect(seen.notFound).toEqual([])
})

test('결제가 끝난 새 주문서 주문의 통합 결제 결과 확인은 주문서 화면으로 간다', async ({ page, request }) => {
  const productId = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!productId) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  const member = await buyer(request)
  await installAuthenticationDouble(page)
  await login(page, member.email, member.password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto(`/checkout?productId=${productId}&quantity=1`)
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const created = page.waitForResponse(
    r => r.request().method() === 'POST' && new URL(r.url()).pathname === `${core}/order-sheets`,
  )
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  const sheet = (await (await created).json()).order.orderNumber
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  await expect(page.getByText('결제가 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
  const seen = watch(page)

  await page.goto('/orders/lookup')
  await page.getByRole('link', { name: '통합 결제 결과 확인', exact: true }).click()
  // 결제 묶음 조회는 404(주문서 번호)라 본인 주문서를 확인하고 주문서 화면으로 바꾼다.
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet}$`))
  await expect(page.getByText('결제가 완료되었어요', { exact: true })).toBeVisible()
  await expect(page.getByText(/찾을 수 없어요|불러오지 못했어요/)).toHaveCount(0)
  const server = await (
    await request.get(`${core}/order-sheets/${sheet}`, { headers: member.headers })
  ).json()
  expect(server.payment).toMatchObject({ orderStatus: 'PAID', paymentStatus: 'APPROVED' })
  expect(seen.legacyPayments).toEqual([])
  // 404는 이 번호의 결제 묶음 조회뿐이다(개발 모드 StrictMode에서는 같은 조회가 두 번 나갈 수 있다).
  expect([...new Set(seen.notFound)]).toEqual([`GET ${core}/payment-groups/${sheet}`])
})
