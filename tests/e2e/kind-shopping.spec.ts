import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1cAAAAASUVORK5CYII=',
  'base64',
)
async function login(page: Page, name = 'user', password = name) {
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill(name)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: name === 'seller' ? '상품 관리' : '내 계정', exact: true }),
  ).toBeVisible()
}
async function bearer(request: APIRequestContext, account = 'seller', password = account) {
  const response = await request.post('/api/member/v1/auth/login', {
    data: { email: account.includes('@') ? account : account + '@local.test', password },
  })
  expect(response.ok()).toBeTruthy()
  return { Authorization: 'Bearer ' + (await response.json()).data.accessToken }
}

test('kind: 통합 등록·이미지·Cart 견적·주문서 생성·조회·결제 전 취소를 확인한다', async ({
  page,
  request,
}) => {
  const name = `쇼핑 기본 상품 ${randomUUID().slice(0, 8)}`
  await login(page, 'seller')
  await page.goto('/seller/products/new')
  await page.getByLabel('상품명', { exact: true }).fill(name)
  await page
    .getByLabel('상품 설명', { exact: true })
    .fill('CDC와 외부 PG를 요구하지 않는 Core 검증')
  await page
    .getByLabel('대표 이미지', { exact: true })
    .setInputFiles({ name: 'product.png', mimeType: 'image/png', buffer: png })
  await page.getByLabel('옵션명 1', { exact: true }).fill('기본')
  await page.getByLabel('판매 가격 1(원)', { exact: true }).fill('1200')
  await page.getByLabel('초기 재고 1(개)', { exact: true }).fill('7')
  const registration = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname.endsWith('/seller/products/registrations') &&
      r.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '상품 등록', exact: true }).click()
  const response = await registration
  expect(response.status()).toBe(201)
  const product = (await response.json()).data
  expect(product.skus).toHaveLength(1)
  expect(product.skus[0]).toMatchObject({ available: 7, reserved: 0, status: 'ON_SALE' })
  await expect(page.getByRole('heading', { name: '상품 등록 완료', exact: true })).toBeVisible()
  expect(await (await request.get(product.mainImageUrl)).body()).toEqual(png)
  await page.getByRole('link', { name: '기본정보 확인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '상품 수정', exact: true })).toBeVisible()
  await expect(page.getByLabel('상품명', { exact: true })).toHaveValue(name)
  const email = `kind-cart-${randomUUID()}@local.test`
  const password = 'KindCartTest123!'
  expect(
    (
      await request.post('/api/member/v1/auth/signup', {
        data: { email, password, displayName: '기본 주문 검증' },
      })
    ).status(),
  ).toBe(201)
  const headers = await bearer(request, email, password)
  const added = await request.post('/api/commercecore/v1/cart/items', {
    headers,
    data: { productId: Number(product.productId), quantity: 1 },
  })
  expect(added.status()).toBe(201)
  const item = await added.json()
  let orderNumber: string | undefined
  try {
    await login(page, email, password)
    await page.goto('/cart')
    const row = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name, exact: true }) })
    await expect(row.getByLabel('상품 금액')).toHaveText('1,200원')
    await row.getByRole('button', { name: '수량 늘리기' }).click()
    await expect(row.locator('output')).toHaveText('2')
    await expect(row.getByLabel('상품 금액')).toHaveText('2,400원')
    const quote = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.endsWith('/cart/checkout') && r.request().method() === 'POST',
    )
    await page.getByRole('link', { name: '선택 상품 주문', exact: true }).click()
    const quoted = await quote
    expect(quoted.status()).toBe(200)
    expect(await quoted.json()).toMatchObject({ totalAmount: 2400, payableAmount: 2400 })
    await page.getByLabel('연락처').fill('01012345678')
    await page.getByLabel('상품별 주문과 통합 결제 금액을 확인했습니다').check()
    const create = page.waitForResponse(
      (r) => new URL(r.url()).pathname.endsWith('/order-sheets') && r.request().method() === 'POST',
    )
    await page.getByRole('button', { name: '통합 주문 만들기', exact: true }).click()
    const created = await create
    expect(created.status()).toBe(201)
    const view = await created.json()
    orderNumber = view.order.orderNumber
    expect(view.order.payableAmount).toBe(2400)
    expect(view.payment.orderStatus).toBe('PENDING')
    const saved = await request.get(`/api/commercecore/v1/order-sheets/${orderNumber}`, { headers })
    expect(saved.status()).toBe(200)
    expect(await saved.json()).toMatchObject({
      order: { orderNumber, payableAmount: 2400 },
      payment: { orderNumber, orderStatus: 'PENDING', amount: 2400 },
    })
    const cancellation = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname.endsWith(`/order-sheets/${orderNumber}/cancel`) &&
        r.request().method() === 'POST',
    )
    await page.getByRole('button', { name: '주문 취소', exact: true }).click()
    expect((await cancellation).status()).toBe(204)
    await expect(page.getByText('주문이 취소되었어요', { exact: true })).toBeVisible()
    expect(
      await (
        await request.get(`/api/commercecore/v1/order-sheets/${orderNumber}`, { headers })
      ).json(),
    ).toMatchObject({ payment: { orderStatus: 'CANCELLED' } })
    await page.goto('/cart')
    await row.getByRole('button', { name: '삭제', exact: true }).click()
    await expect(row).toHaveCount(0)
  } finally {
    if (orderNumber) {
      const current = await request.get(`/api/commercecore/v1/order-sheets/${orderNumber}`, {
        headers,
      })
      expect(current.status()).toBe(200)
      if ((await current.json()).payment.orderStatus === 'PENDING') {
        expect(
          (
            await request.post(`/api/commercecore/v1/order-sheets/${orderNumber}/cancel`, {
              headers,
            })
          ).status(),
        ).toBe(204)
      }
    }
    const removed = await request.delete(`/api/commercecore/v1/cart/items/${item.id}`, { headers })
    expect([204, 404]).toContain(removed.status())
  }
})
test('kind: 회원 가입·프로필 변경·탈퇴를 확인한다', async ({ page }) => {
  const email = 'e2e-' + randomUUID() + '@local.test'
  const password = 'TestPassword123!'
  await page.goto('/signup')
  await page.getByLabel('이메일', { exact: true }).fill(email)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByLabel('이름', { exact: true }).fill('E2E 회원')
  await page.getByRole('button', { name: '가입하기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
  await login(page, email, password)
  await page.getByRole('button', { name: '이름 변경', exact: true }).click()
  await page.getByLabel('변경할 이름').fill('변경된 회원')
  await page.getByRole('button', { name: '이름 저장' }).click()
  await expect(page.getByText('변경된 회원', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '회원 탈퇴', exact: true }).click()
  await page.getByLabel('현재 비밀번호').fill(password)
  await page.getByRole('button', { name: '탈퇴 확정' }).click()
  await expect(page.getByRole('link', { name: '로그인', exact: true })).toBeVisible()
})

test('kind: 일반 회원의 판매자 접근을 막고 판매자 세션을 폐기한다', async ({ page, request }) => {
  await page.goto('/seller/products')
  await page.getByLabel('아이디 또는 이메일').fill('user')
  await page.getByLabel('비밀번호', { exact: true }).fill('user')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByText('판매자만 접근할 수 있어요.', { exact: true })).toBeVisible()
  const user = await bearer(request, 'user')
  expect(
    (await request.get('/api/commercecore/v1/seller/products', { headers: user })).status(),
  ).toBe(403)
  await login(page, 'seller')
  const seller = await bearer(request)
  await page.getByRole('link', { name: '← 쇼핑몰로' }).click()
  await page
    .getByRole('link', { name: '마이페이지', exact: true })
    .filter({ visible: true })
    .first()
    .click()
  await page.getByRole('button', { name: '내 모든 세션 종료' }).click()
  await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
  expect((await request.get('/api/member/v1/members/me', { headers: seller })).status()).toBe(401)
})

test('kind: 새로고침은 검증된 로그인을 복원하고 로그아웃 후에는 복원하지 않는다', async ({
  page,
}) => {
  await login(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
  await page.goto('/orders/lookup')
  await expect(page.getByRole('heading', { name: '주문 내역', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '로그아웃', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
  expect(
    await page.evaluate(() =>
      Object.keys(sessionStorage).some((key) => key.startsWith('shoppinglive:refresh:')),
    ),
  ).toBeFalsy()
  await page.goto('/cart')
  await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
})
