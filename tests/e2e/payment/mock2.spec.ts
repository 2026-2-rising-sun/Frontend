import { randomUUID } from 'node:crypto'
import type { APIRequestContext } from '@playwright/test'
import { expect, login, test } from '../shopping/fixture'
import { signUpBuyer } from '../support/buyer'

// 토스 장애 → Payment가 새 결제창을 MOCK_2로 고른다 → 앱의 MOCK_2 확인 화면으로 결제 → PAID(#111).
// 준비: Payment를 PAYMENT_PG_MOCK2_BASE_URL·PAYMENT_PG_MOCK2_SECRET_KEY와 함께 띄운다(tests/README.md).
// 토스 Mock(WireMock admin 59080)에 우선순위 1 503 stub을 넣어 서킷을 열고, 끝나면 반드시 지운다.
const core = '/api/commercecore/v1'
const tossAdmin = process.env.E2E_TOSS_MOCK_ADMIN_URL ?? 'http://127.0.0.1:59080/__admin'
const marker = { e2e: 'frontend-111-mock2' }

async function removeFaults(request: APIRequestContext) {
  const { mappings } = await (await request.get(`${tossAdmin}/mappings`)).json()
  for (const mapping of mappings as { id: string; metadata?: Record<string, string> }[]) {
    if (mapping.metadata?.e2e === marker.e2e) {
      expect((await request.delete(`${tossAdmin}/mappings/${mapping.id}`)).ok()).toBe(true)
    }
  }
}
async function remainingFaults(request: APIRequestContext) {
  const { mappings } = await (await request.get(`${tossAdmin}/mappings`)).json()
  return (mappings as { metadata?: Record<string, string> }[]).filter(
    (m) => m.metadata?.e2e === marker.e2e,
  ).length
}
/** 새 구매자로 API 주문서를 만든다. 결제창(checkout)은 호출하는 쪽이 연다. */
async function apiSheet(request: APIRequestContext, productId: string) {
  const { email, password } = await signUpBuyer(request)
  const token = (
    await (await request.post('/api/member/v1/auth/login', { data: { email, password } })).json()
  ).data.accessToken
  const headers = { Authorization: `Bearer ${token}` }
  const quote = await (
    await request.get(`${core}/orders/checkout`, { headers, params: { productId, quantity: 1 } })
  ).json()
  const created = await request.post(`${core}/order-sheets`, {
    headers: { ...headers, 'X-Idempotency-Key': randomUUID() },
    data: {
      items: [{ skuId: quote.skuId, quantity: 1 }],
      buyerName: 'e2e 구매자',
      buyerPhone: '01012345678',
      expectedAmount: quote.payableAmount ?? quote.totalAmount,
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const number: string = (await created.json()).order.orderNumber
  const path = `${core}/order-sheets/${encodeURIComponent(number)}`
  return {
    number,
    checkout: async () => {
      const r = await request.post(`${path}/payment/checkouts`, { headers })
      expect(r.ok(), await r.text()).toBe(true)
      return r.json()
    },
    approve: (pgOrderId: string, amount: number) =>
      request.post(`${path}/payment/approval`, {
        headers: { ...headers, 'X-Idempotency-Key': randomUUID() },
        data: { paymentKey: `shopping-${randomUUID()}`, pgOrderId, amount },
      }),
    get: async () => (await (await request.get(path, { headers })).json()).payment,
  }
}

test.beforeAll(async ({ request }) => {
  await removeFaults(request)
})
test.afterAll(async ({ request }) => {
  await removeFaults(request)
  expect(await remainingFaults(request), '토스 Mock 장애 stub 정리').toBe(0)
})

test('토스 장애로 결제창이 MOCK_2면 MOCK_2 확인 화면으로 결제해 PAID가 되고, 장애가 풀리면 다시 TOSS로 돌아온다', async ({
  page,
  request,
}) => {
  test.setTimeout(300000)
  const productId = process.env.SHOPPING_E2E_PRODUCT_ID
  if (!productId) throw new Error('격리 환경의 SHOPPING_E2E_PRODUCT_ID 값을 지정하세요.')
  // 화면 구매자의 주문서를 먼저 만들어 둔다. 서킷이 열려 있는 시간(약 30초) 안에 결제를 끝내기 위해서다.
  const { email, password } = await signUpBuyer(request)
  await login(page, email, password)
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto(`/checkout?productId=${productId}&quantity=1`)
  await page.getByLabel('주문자 이름').fill('e2e 구매자')
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const created = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `${core}/order-sheets`,
  )
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  const sheet: string = (await (await created).json()).order.orderNumber
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()

  // 1. 토스 Mock에 503 주입 → 새 구매자들의 승인 실패로 pgToss 서킷 OPEN(결제창이 MOCK_2가 될 때까지)
  const fault = await request.post(`${tossAdmin}/mappings`, {
    data: {
      priority: 1,
      metadata: marker,
      request: { method: 'ANY', urlPathPattern: '/v1/payments/.*' },
      response: {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
        jsonBody: { code: 'SERVICE_UNAVAILABLE', message: 'fault injected' },
      },
    },
  })
  expect(fault.status()).toBe(201)
  let failedApprovals = 0
  let opened = false
  for (let i = 0; i < 25 && !opened; i++) {
    const trip = await apiSheet(request, productId)
    const window = await trip.checkout()
    if (window.pgProvider === 'MOCK_2') {
      opened = true
      break
    }
    expect(window.pgProvider).toBe('TOSS')
    const approval = await trip.approve(window.pgOrderId, window.amount)
    expect(approval.status(), await approval.text()).toBeLessThan(300)
    failedApprovals++
  }
  expect(opened, `승인 실패 ${failedApprovals}건 뒤 MOCK_2 결제창`).toBe(true)

  // 2. 화면 구매자: 결제창 MOCK_2 → 앱 안 MOCK_2 확인 화면 → 결제 → payment-return 콜백 → 승인 → PAID
  const checkout = page.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      new URL(r.url()).pathname.endsWith(`/order-sheets/${sheet}/payment/checkouts`),
  )
  const approval = page.waitForRequest(
    (r) =>
      r.method() === 'POST' &&
      new URL(r.url()).pathname.endsWith(`/order-sheets/${sheet}/payment/approval`),
  )
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  const opening = await (await checkout).json()
  expect(opening.pgProvider).toBe('MOCK_2')
  const dialog = page.getByRole('dialog', { name: '테스트 결제사 결제' })
  await expect(dialog.getByText('테스트 결제사(MOCK_2) — 실제 결제 아님')).toBeVisible()
  await dialog.getByRole('button', { name: '결제', exact: true }).click()
  const body = (await approval).postDataJSON()
  expect(body).toMatchObject({ pgOrderId: opening.pgOrderId, amount: opening.amount })
  expect(body.paymentKey).toMatch(/^mock2-/)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet}\\?completed=1$`))
  const token = (
    await (await request.post('/api/member/v1/auth/login', { data: { email, password } })).json()
  ).data.accessToken
  const server = (
    await (
      await request.get(`${core}/order-sheets/${sheet}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()
  ).payment
  expect(server).toMatchObject({
    orderStatus: 'PAID',
    paymentStatus: 'APPROVED',
    pgProvider: 'MOCK_2',
  })
  test.info().annotations.push({
    type: 'mock2',
    description: `실패 승인 ${failedApprovals}건 뒤 OPEN, ${sheet} ${server.orderStatus}·${server.paymentStatus}·${server.pgProvider}`,
  })

  // 3. 장애 해제 → 새 결제창이 다시 TOSS, 그 결제창으로 승인하면 PAID·TOSS
  await removeFaults(request)
  expect(await remainingFaults(request)).toBe(0)
  const probe = await apiSheet(request, productId)
  const started = Date.now()
  let recovered: { pgProvider: string; pgOrderId: string; amount: number } | undefined
  await expect
    .poll(
      async () => {
        recovered = await probe.checkout()
        return recovered!.pgProvider
      },
      { timeout: 150000, intervals: [3000] },
    )
    .toBe('TOSS')
  const tossApproval = await probe.approve(recovered!.pgOrderId, recovered!.amount)
  expect(tossApproval.ok()).toBe(true)
  await expect.poll(async () => (await probe.get()).orderStatus, { timeout: 30000 }).toBe('PAID')
  expect(await probe.get()).toMatchObject({ paymentStatus: 'APPROVED', pgProvider: 'TOSS' })
  test.info().annotations.push({
    type: 'recovery',
    description: `stub 삭제 ${Math.round((Date.now() - started) / 1000)}초 뒤 TOSS, ${probe.number} PAID·TOSS`,
  })
})
