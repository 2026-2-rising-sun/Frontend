import { test, expect, type Page, type Request } from '@playwright/test'
test('판매자 환불 조회가 3초보다 느려도 중복 조회 없이 완료 상태를 반영한다', async ({ page }) => {
  let requests = 0
  let slow = false
  let completed = false
  let release!: () => void
  const delayed = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/api\/(member|commercecore|catalog|notification)\//, async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.includes('/auth/'))
      return route.fulfill({
        json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } },
      })
    if (path.endsWith('/members/me'))
      return route.fulfill({
        json: {
          success: true,
          data: {
            memberId: '00000000-0000-0000-0000-000000000001',
            displayName: '회원',
            email: 'user@test.dev',
            roles: ['SELLER'],
          },
        },
      })
    if (path.endsWith('/unread-count'))
      return route.fulfill({ json: { success: true, data: { unreadCount: 0 } } })
    if (path.endsWith('/seller/products'))
      return route.fulfill({
        json: {
          success: true,
          data: { items: [], page: 0, size: 20, totalPages: 0, totalElements: 0 },
        },
      })
    if (path.endsWith('/seller/refunds/42')) {
      requests++
      if (slow) await delayed
      const refund = {
        id: 42,
        paymentGroupNumber: 'PG-SLOW',
        status: completed ? 'SUCCESS' : 'PROCESSING',
        refundAmount: 1000,
        cumulativeRefundAmount: completed ? 1000 : 0,
        requestedAt: '2026-10-17T00:00:00Z',
        resolvedAt: completed ? '2026-10-17T00:00:01Z' : null,
        targets: [],
        recovery: null,
      }
      return route.fulfill({ json: refund })
    }
    return route.fulfill({ status: 404 })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('user@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login$/)
  await page.clock.install()
  await page.goto('/seller/refunds/42')
  await expect(page.getByRole('heading', { name: '환불 처리 중', exact: true })).toBeVisible()
  const initialRequests = requests
  slow = true
  await page.clock.fastForward(3100)
  await expect.poll(() => requests).toBe(initialRequests + 1)
  const refresh = page.getByRole('button', { name: '상태 새로고침', exact: true })
  await expect(refresh).toBeDisabled()
  await page.clock.fastForward(15000)
  expect(requests).toBe(initialRequests + 1)
  completed = true
  release()
  await expect(page.getByRole('heading', { name: '환불 완료', exact: true })).toBeVisible()
  await expect(refresh).toBeEnabled()
})

test('판매자 환불 복구 정보는 처리 중에만 표시하고 완료 시각과 구분한다', async ({ page }) => {
  let status = 'PROCESSING'
  let exhausted = false
  let recovery = true
  await page.route(/\/api\/(member|commercecore|catalog|notification|live)\//, async (route) => {
    const path = new URL(route.request().url()).pathname
    let data: unknown
    if (path.includes('/auth/')) data = { accessToken: 'token', refreshToken: 'refresh' }
    else if (path.endsWith('/members/me'))
      data = {
        memberId: '00000000-0000-0000-0000-000000000001',
        displayName: '회원',
        email: 'user@test.dev',
        roles: ['SELLER'],
      }
    else if (path.endsWith('/unread-count')) data = { unreadCount: 0 }
    else if (path.endsWith('/seller/products'))
      data = { items: [], page: 0, size: 20, totalElements: 0 }
    else if (path.includes('/refunds')) {
      const refund = {
        id: 42,
        paymentGroupNumber: 'PG-R',
        status,
        refundAmount: 1000,
        cumulativeRefundAmount: 0,
        requestedAt: '2026-10-17T00:00:00Z',
        resolvedAt: null,
        targets: [],
        recovery: recovery
          ? { retryCount: 2, retryExhausted: exhausted, nextActionAt: '2026-10-17T01:00:00Z' }
          : null,
      }
      data = refund
    } else return route.fulfill({ status: 404 })
    return route.fulfill({ json: { success: true, data } })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('user@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login$/)
  await page.goto('/seller/refunds/42')
  await expect(page.getByText('추가 재시도 2회', { exact: true })).toBeVisible()
  await expect(page.getByText(/환불 완료 시각이 아닙니다/)).toBeVisible()
  const refresh = page.getByRole('button', { name: '상태 새로고침', exact: true })
  status = 'UNKNOWN'
  exhausted = true
  await refresh.click()
  await expect(page.getByText(/자동 재시도 이후에도 기존 요청의 결과/)).toBeVisible()
  for (const terminal of ['SUCCESS', 'FAILED']) {
    status = terminal
    await refresh.click()
    await expect(
      page.getByRole('heading', {
        name: terminal === 'SUCCESS' ? '환불 완료' : '환불 실패',
        exact: true,
      }),
    ).toBeVisible()
    await expect(page.getByText(/추가 재시도/)).toHaveCount(0)
  }
  status = 'PROCESSING'
  recovery = false
  await refresh.click()
  await expect(page.getByRole('heading', { name: '환불 처리 중', exact: true })).toBeVisible()
  await expect(page.getByText(/다음 처리 대상 시각/)).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

// 구매자 주문 상세(OrderDetail·ItemRefundRequest): 결제 완료 주문서 OS-R의 상품 1개(orderItemId 301, 단가 1000원).
const sheet = (quantity: number) => ({
  order: {
    orderNumber: 'OS-R',
    status: 'PAID',
    failureReason: null,
    totalAmount: 1000 * quantity,
    discountAmount: 0,
    payableAmount: 1000 * quantity,
    expiresAt: '2026-10-17T00:10:00Z',
    processingExpiresAt: null,
    paymentId: 9,
    couponId: null,
    couponOrderItemId: null,
    createdAt: '2026-10-17T00:00:00Z',
    items: [
      {
        orderItemId: 301,
        skuId: 71,
        productId: 4,
        productName: '환불 상품',
        sellerId: 'seller',
        mainImageUrl: null,
        selectedOptions: null,
        quantity,
        unitPrice: 1000,
        totalAmount: 1000 * quantity,
        discountAmount: 0,
        payableAmount: 1000 * quantity,
        sourceCartItemId: null,
        sourceCartVersion: null,
        status: 'PAID',
      },
    ],
  },
  payment: {
    orderNumber: 'OS-R',
    orderStatus: 'PAID',
    paymentId: 9,
    paymentStatus: 'APPROVED',
    pgProvider: 'TOSS',
    pgOrderId: 'pg-r',
    amount: 1000 * quantity,
    expiresAt: '2026-10-17T00:10:00Z',
    processingExpiresAt: null,
    refundStatus: null,
  },
})
const target = (quantity: number) => ({
  orderId: 301,
  cartItemId: null,
  productName: '환불 상품',
  quantity,
  refundAmount: 1000 * quantity,
  refundable: true,
  unavailableReason: null,
  unitPrice: 1000,
})
const buyerRefund = (status: string, quantity = 1) => ({
  id: 51,
  paymentGroupNumber: 'OS-R',
  status,
  refundAmount: 1000 * quantity,
  cumulativeRefundAmount: status === 'SUCCESS' ? 1000 * quantity : 0,
  requestedAt: '2026-10-17T00:01:00Z',
  resolvedAt: null,
  targets: [
    {
      orderId: 301,
      cartItemId: null,
      productId: 4,
      productName: '환불 상품',
      quantity,
      refundAmount: 1000 * quantity,
    },
  ],
  recovery: null,
})
/** targets·refunds가 숫자를 돌려주면 그 HTTP 상태의 오류로 응답한다. */
async function buyerSheet(
  page: Page,
  quantity: number,
  targets: () => unknown,
  refunds: (request: Request) => unknown | Promise<unknown>,
) {
  await page.route(/\/api\/(member|commercecore|catalog|notification|live)\//, async (route) => {
    const path = new URL(route.request().url()).pathname
    let data: unknown
    if (path.includes('/auth/')) data = { accessToken: 'token', refreshToken: 'refresh' }
    else if (path.endsWith('/members/me'))
      data = {
        memberId: '00000000-0000-0000-0000-000000000001',
        displayName: '회원',
        email: 'user@test.dev',
        roles: ['USER'],
      }
    else if (path.endsWith('/unread-count')) data = { unreadCount: 0 }
    else if (path.endsWith('/order-sheets/OS-R')) data = sheet(quantity)
    else if (path.endsWith('/payment-groups/OS-R/refundable-targets')) data = targets()
    else if (path.endsWith('/payment-groups/OS-R/refunds')) data = await refunds(route.request())
    else return route.fulfill({ status: 404 })
    if (typeof data === 'number')
      return route.fulfill({
        status: data,
        json: { success: false, data: null, error: { code: 'UNAVAILABLE', message: '조회 실패' } },
      })
    return route.fulfill({ json: { success: true, data } })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('user@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login$/)
}

test('구매자 환불 대상 조회가 실패하면 오류를 보이고 새로고침으로 복구한다', async ({ page }) => {
  let available = false
  await buyerSheet(
    page,
    1,
    () => (available ? [target(1)] : 503),
    () => [],
  )
  await page.goto('/order-sheets/OS-R')
  const failed = page.getByText('환불 가능 여부를 확인하지 못했어요', { exact: true })
  await expect(failed).toBeVisible()
  await expect(page.getByRole('button', { name: '환불 요청', exact: true })).toHaveCount(0)
  available = true
  await page
    .getByRole('region', { name: '환불 내역' })
    .getByRole('button', { name: '새로고침', exact: true })
    .click()
  await expect(page.getByRole('button', { name: '환불 요청', exact: true })).toBeVisible()
  await expect(failed).toHaveCount(0)
})

test('구매자 처리 중 환불은 느린 조회를 중복하지 않고 MAX_POLLS(20회)에서 자동 갱신을 멈춘다', async ({
  page,
}) => {
  let requests = 0
  let slow = false
  let release!: () => void
  const delayed = new Promise<void>((resolve) => {
    release = resolve
  })
  await buyerSheet(
    page,
    1,
    () => [{ ...target(1), refundable: false, unavailableReason: 'ALREADY_REQUESTED' }],
    async () => {
      requests++
      if (slow) await delayed
      // 서버가 내부 재시도 정보를 내려도 구매자 화면은 숨긴다(hideRecovery).
      return [
        {
          ...buyerRefund('PROCESSING'),
          recovery: { retryCount: 2, retryExhausted: false, nextActionAt: '2026-10-17T01:00:00Z' },
        },
      ]
    },
  )
  await page.clock.install()
  await page.goto('/order-sheets/OS-R')
  const history = page.getByRole('region', { name: '환불 내역' })
  await expect(history.getByRole('heading', { name: '환불 처리 중', exact: true })).toBeVisible()
  await expect(history.getByText(/추가 재시도|다음 처리 대상 시각/)).toHaveCount(0)
  const initialRequests = requests
  slow = true
  await page.clock.fastForward(3100)
  await expect.poll(() => requests).toBe(initialRequests + 1)
  // 응답이 늦어도 다음 갱신을 예약하지 않는다.
  await page.clock.fastForward(15000)
  expect(requests).toBe(initialRequests + 1)
  slow = false
  release()
  for (let poll = 2; poll <= 20; poll++) {
    await page.clock.fastForward(3100)
    await expect.poll(() => requests).toBe(initialRequests + poll)
  }
  await expect(
    history.getByText('환불 결과를 자동으로 확인하는 것을 멈췄어요', { exact: true }),
  ).toBeVisible()
  await page.clock.fastForward(30000)
  expect(requests).toBe(initialRequests + 20)
})

test('구매자 수량을 줄여 환불하면 주문 항목과 수량만 POST 본문으로 보낸다', async ({ page }) => {
  const posts: { body: unknown; key: string | undefined }[] = []
  await buyerSheet(
    page,
    3,
    () => [posts.length ? { ...target(3), refundableQuantity: 1 } : target(3)],
    (request) => {
      if (request.method() !== 'POST') return posts.length ? [buyerRefund('SUCCESS', 2)] : []
      posts.push({ body: request.postDataJSON(), key: request.headers()['idempotency-key'] })
      return buyerRefund('SUCCESS', 2)
    },
  )
  await page.goto('/order-sheets/OS-R')
  await page.getByRole('button', { name: '환불 요청', exact: true }).click()
  const panel = page.getByRole('region', { name: '환불 요청', exact: true })
  await expect(panel.getByRole('checkbox', { name: '환불 상품' })).toBeChecked()
  await expect(panel.getByText('3,000원').first()).toBeVisible()
  await panel.getByRole('button', { name: '수량 줄이기' }).click()
  await expect(panel.getByText('2,000원').first()).toBeVisible()
  await panel.getByRole('button', { name: '환불 요청', exact: true }).click()
  await page.getByRole('button', { name: '환불 요청하기', exact: true }).click()
  await expect(page.getByText('환불이 완료됐어요.', { exact: true })).toBeVisible()
  expect(posts).toHaveLength(1)
  expect(posts[0].body).toEqual({ items: [{ orderId: 301, quantity: 2 }] })
  expect(posts[0].key).toBeTruthy()
})
