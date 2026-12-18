import { randomUUID } from 'node:crypto'
import type { APIRequestContext } from '@playwright/test'
import { login } from '../shopping/fixture'
import { signUpBuyer } from '../support/buyer'
import { buyNow, SAMPLE } from '../support/orderSheet'
import { bearer, expect, test } from '../support/realServer'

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
  return (mappings as { metadata?: Record<string, string> }[])
    .filter(m => m.metadata?.e2e === marker.e2e)
    .length
}
/** 새 구매자로 API 주문을 만든다(결제 대기 전). 결제창(checkout)·승인은 호출하는 쪽이 한다. */
async function apiOrder(request: APIRequestContext) {
  const { email, password } = await signUpBuyer(request)
  const headers = await bearer(request, email, password)
  const product = (await (await request.get(`/api/catalog/v1/products/${SAMPLE.productId}`)).json()).data
  const created = await request.post(`${core}/orders`, {
    headers: { ...headers, 'X-Idempotency-Key': randomUUID() },
    data: { cartOrder: false, items: [{ skuId: SAMPLE.skuId, productVersion: product.version, quantity: 1 }] },
  })
  expect(created.status(), await created.text()).toBeLessThan(300)
  const order = (await created.json()).data
  const path = `${core}/orders/${encodeURIComponent(order.orderNumber)}`
  return {
    number: order.orderNumber as string,
    amount: order.paymentAmount as number,
    checkout: async () => {
      const r = await request.post(`${path}/checkout`, { headers, data: { amount: order.paymentAmount } })
      expect(r.ok(), await r.text()).toBe(true)
      return (await r.json()).data.paymentWindow as { pgProvider: string; pgOrderId: string; amount: number }
    },
    approve: (pgOrderId: string) =>
      request.post(`${path}/approval`, { headers, data: { paymentKey: `shopping-${randomUUID()}`, pgOrderId } }),
    get: async () => (await (await request.get(path, { headers })).json()).data,
  }
}

test.beforeAll(async ({ request }) => { await removeFaults(request) })
test.afterAll(async ({ request }) => {
  await removeFaults(request)
  expect(await remainingFaults(request), '토스 Mock 장애 stub 정리').toBe(0)
})

test('토스 장애로 결제창이 MOCK_2면 MOCK_2 확인 화면으로 결제해 PAID가 되고, 장애가 풀리면 다시 TOSS로 돌아온다', async ({ page, request }) => {
  test.setTimeout(300000)
  // 화면 구매자의 주문서를 먼저 만들어 둔다. 서킷이 열려 있는 시간(약 30초) 안에 결제를 끝내기 위해서다.
  const { email, password } = await signUpBuyer(request)
  await login(page, email, password)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  const sheet = await buyNow(page)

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
    const trip = await apiOrder(request)
    const window = await trip.checkout()
    if (window.pgProvider === 'MOCK_2') {
      opened = true
      break
    }
    expect(window.pgProvider).toBe('TOSS')
    const approval = await trip.approve(window.pgOrderId)
    expect(approval.status(), await approval.text()).toBeLessThan(300)
    failedApprovals++
  }
  expect(opened, `승인 실패 ${failedApprovals}건 뒤 MOCK_2 결제창`).toBe(true)

  // 2. 화면 구매자: 결제창 MOCK_2 → 앱 안 MOCK_2 확인 화면 → 결제 → payment-return 콜백 → 승인 → PAID
  const checkout = page.waitForResponse(r =>
    r.request().method() === 'POST' &&
    new URL(r.url()).pathname === `${core}/orders/${sheet}/checkout`,
  )
  const approval = page.waitForRequest(r =>
    r.method() === 'POST' && new URL(r.url()).pathname === `${core}/orders/${sheet}/approval`,
  )
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  await page.getByRole('button', { name: /원 결제하기$/ }).click()
  const opening = (await (await checkout).json()).data.paymentWindow
  expect(opening.pgProvider).toBe('MOCK_2')
  const dialog = page.getByRole('dialog', { name: '테스트 결제사 결제' })
  await expect(dialog.getByText('테스트 결제사(MOCK_2) — 실제 결제 아님')).toBeVisible()
  await dialog.getByRole('button', { name: '결제', exact: true }).click()
  const body = (await approval).postDataJSON()
  expect(body).toMatchObject({ pgOrderId: opening.pgOrderId })
  expect(body.paymentKey).toMatch(/^mock2-/)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
  await expect(page).toHaveURL(new RegExp(`/order-sheets/${sheet}\\?completed=1$`))
  const headers = await bearer(request, email, password)
  const server = (await (await request.get(`${core}/orders/${sheet}`, { headers })).json()).data
  expect(server).toMatchObject({ status: 'PAID', paymentAmount: opening.amount })
  test.info().annotations.push({
    type: 'mock2',
    description: `실패 승인 ${failedApprovals}건 뒤 OPEN, ${sheet} ${server.status}·MOCK_2`,
  })

  // 3. 장애 해제 → 새 결제창이 다시 TOSS, 그 결제창으로 승인하면 PAID·TOSS
  await removeFaults(request)
  expect(await remainingFaults(request)).toBe(0)
  const probe = await apiOrder(request)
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
  const tossApproval = await probe.approve(recovered!.pgOrderId)
  expect(tossApproval.ok()).toBe(true)
  await expect.poll(async () => (await probe.get()).status, { timeout: 30000 }).toBe('PAID')
  test.info().annotations.push({
    type: 'recovery',
    description: `stub 삭제 ${Math.round((Date.now() - started) / 1000)}초 뒤 TOSS, ${probe.number} PAID·TOSS`,
  })
})
