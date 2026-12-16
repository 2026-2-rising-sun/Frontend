import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { installAuthenticationDouble } from './support/paymentAuthentication'
import { signUpBuyer } from './support/buyer'
test.beforeEach(async ({ page }) => {
  await installAuthenticationDouble(page)
})
// Core의 60초 재고 배치와 Catalog의 5초 부분 색인을 기다린다. 두 상품 fixture도 같은 배치에 들어갈 수 있다.
test.setTimeout(240000)
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1cAAAAASUVORK5CYII=',
  'base64',
)
async function waitForCatalogProduct(
  request: APIRequestContext,
  productId: string | number,
  expected: Record<string, unknown> = {},
) {
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/catalog/v1/products/${productId}`)
        return { status: response.status(), body: await response.json() }
      },
      { timeout: 90000, message: `상품 ${productId}의 CDC·색인 반영` },
    )
    .toMatchObject({
      status: 200,
      body: {
        success: true,
        data: { productId: Number(productId), salesStatus: 'ON_SALE', ...expected },
      },
    })
}
async function openHomeProduct(
  page: Page,
  request: APIRequestContext,
  product: { productId: string; name: string },
) {
  // 홈 판매 인기(HourlyRanking) 조회와 같은 판매 중·LATEST·10건으로 확인한다. 상세 공개와 검색 색인은 별도 준비 단계다.
  const expected = {
    productId: Number(product.productId),
    name: product.name,
    salesStatus: 'ON_SALE',
  }
  await expect
    .poll(
      async () => {
        const response = await request.get('/api/catalog/v1/products', {
          params: { size: 10, sort: 'LATEST', status: 'ON_SALE' },
        })
        return { status: response.status(), body: await response.json() }
      },
      { timeout: 90000, message: `홈 첫 목록에 상품 ${product.productId}의 검색 색인 반영` },
    )
    .toMatchObject({
      status: 200,
      body: {
        success: true,
        data: { items: expect.arrayContaining([expect.objectContaining(expected)]) },
      },
    })
  await page.getByRole('link', { name: 'BERRY ON 홈', exact: true }).click()
  const card = page
    .getByRole('region', { name: /기준 판매 인기/ })
    .locator(`a[href="/products/${product.productId}"]`)
    .first()
  await expect(card).toBeVisible({ timeout: 10000 })
  await expect(card).toHaveAttribute('href', `/products/${product.productId}`)
  await expect(card).toContainText(product.name)
  await card.click({ timeout: 10000 })
  await expect(page.getByRole('heading', { name: product.name, exact: true })).toBeVisible()
}
async function login(page: Page, name = 'user', password = name) {
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill(name)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: name === 'seller' ? '상품 관리' : '내 계정', exact: true }),
  ).toBeVisible()
}
async function bearer(request: APIRequestContext, account = 'seller') {
  const response = await request.post('/api/member/v1/auth/login', {
    data: { email: account + '@local.test', password: account },
  })
  expect(response.ok()).toBeTruthy()
  return { Authorization: 'Bearer ' + (await response.json()).data.accessToken }
}
async function fixture(request: APIRequestContext, waitCatalog = true) {
  const headers = await bearer(request)
  const name = 'E2E 상품 ' + randomUUID().slice(0, 8)
  const created = await request.post('/api/commercecore/v1/seller/products/registrations', {
    headers: { ...headers, 'X-Idempotency-Key': randomUUID() },
    multipart: {
      file: { name: 'fixture.png', mimeType: 'image/png', buffer: png },
      request: {
        name: 'request.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({
            name,
            description: '실제 쇼핑 통합 검증',
            skus: [{ optionLabel: '기본', price: 10000, initialStock: 20 }],
          }),
        ),
      },
    },
  })
  expect(created.status()).toBe(201)
  const bundle = (await created.json()).data
  const productId = String(bundle.productId)
  if (waitCatalog) await waitForCatalogProduct(request, productId)
  const checkout = await request.get(
    `/api/commercecore/v1/orders/checkout?productId=${productId}&quantity=1`,
    { headers },
  )
  expect(checkout.status()).toBe(200)
  const salesId = (await checkout.json()).salesId
  return { productId, name, headers, salesId }
}
test('kind: 판매자 통합 등록·가격·재고·공개 상태와 Catalog 반영을 확인한다', async ({
  page,
  request,
}) => {
  const name = '판매자 화면 ' + randomUUID().slice(0, 8)
  await login(page, 'seller')
  await page.getByRole('link', { name: '+ 상품 등록', exact: true }).click()
  await page.getByLabel('상품명', { exact: true }).fill(name)
  await page.getByLabel('상품 설명', { exact: true }).fill('프론트 연동 확인')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'product.png', mimeType: 'image/png', buffer: png })
  await page.getByLabel('옵션명 1', { exact: true }).fill('기본')
  await page.getByLabel('판매 가격 1(원)', { exact: true }).fill('12000')
  await page.getByLabel('초기 재고 1(개)', { exact: true }).fill('8')
  const registration = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname.endsWith('/seller/products/registrations') &&
      r.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '상품 등록', exact: true }).click()
  const registered = await registration
  expect(registered.status()).toBe(201)
  const product = (await registered.json()).data
  await expect(page.getByRole('heading', { name: '상품 등록 완료', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '기본정보 확인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '상품 수정', exact: true })).toBeVisible()
  await page.getByLabel(/재고 증감량/).fill('-2')
  await page.getByRole('button', { name: '재고 수정', exact: true }).click()
  await expect(page.getByLabel('재고 증감량(개) — 현재 6', { exact: true })).toBeVisible()
  await page.getByLabel(/판매 가격\(원\) — 현재/).fill('13000')
  await page.getByRole('button', { name: '가격 변경', exact: true }).click()
  await expect(page.getByLabel(/판매 가격.*13,000/)).toBeVisible()
  await page.getByLabel('상품 설명', { exact: true }).fill('수정한 상품 설명')
  await page.getByRole('button', { name: '기본정보 저장', exact: true }).click()
  await expect(page.getByText('기본정보를 저장했어요.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '비공개로 전환' }).click()
  await expect(page.getByRole('button', { name: '공개 재개', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '공개 재개', exact: true }).click()
  await expect(page.getByRole('button', { name: '비공개로 전환' })).toBeVisible()
  const productId = product.productId
  // Core 원본 저장과 Catalog 상품·판매 사본 반영은 별도 단계다.
  await waitForCatalogProduct(request, productId, {
    name,
    description: '수정한 상품 설명',
    price: 13000,
    available: 6,
  })
  await page.getByRole('link', { name: '공개 상세 보기' }).click()
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  const publicImage = page.getByRole('img', { name, exact: true })
  await expect(publicImage).toHaveAttribute('src', product.mainImageUrl)
  const image = await request.get(product.mainImageUrl)
  expect(image.status()).toBe(200)
  expect(await image.body()).toEqual(png)
  await expect
    .poll(() =>
      publicImage.evaluate(
        (image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
      ),
    )
    .toBe(true)
  await page.screenshot({ path: 'test-artifacts/kind-product-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('link', { name: '바로 구매', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: 'test-artifacts/kind-product-mobile.png', fullPage: true })
})

test('통합: Cart 변경·선택 주문·인증·결제 결과와 본인 이력을 확인한다', async ({
  page,
  request,
}) => {
  const [{ productId, name }, other] = await Promise.all([fixture(request), fixture(request)])
  expect(
    (
      await request.post('/api/commercecore/v1/cart/items', {
        headers: await bearer(request, 'user'),
        data: { productId: Number(other.productId), quantity: 1 },
      })
    ).ok(),
  ).toBeTruthy()
  await login(page)
  await openHomeProduct(page, request, { productId, name })
  await page.getByRole('button', { name: '장바구니 담기', exact: true }).click()
  await expect(page.getByText('장바구니에 담았어요.', { exact: true })).toBeVisible()
  await page
    .getByRole('navigation', { name: '계정 메뉴' })
    .getByRole('link', { name: '장바구니', exact: true })
    .click()
  const row = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
  const otherRow = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: other.name, exact: true }) })
  const total = page.getByRole('region', { name: '장바구니 합계' }).locator('strong')
  await expect(row.getByLabel('상품 금액')).toHaveText('10,000원')
  await expect(otherRow.getByLabel('상품 금액')).toHaveText('10,000원')
  const initialTotal = Number((await total.innerText()).replace(/[^0-9]/g, ''))
  expect(
    (
      await request.patch(`/api/commercecore/v1/sales/${other.salesId}/price`, {
        headers: other.headers,
        data: { price: 11000 },
      })
    ).ok(),
  ).toBeTruthy()
  await expect(row.getByRole('button', { name: '수량 줄이기' })).toBeDisabled()
  await expect(row.getByRole('button', { name: '수량 저장' })).toHaveCount(0)
  const refreshed = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/commercecore/v1/cart/items') &&
      response.request().method() === 'GET',
  )
  await row.getByRole('button', { name: '수량 늘리기' }).click()
  await refreshed
  await expect(row.locator('output')).toHaveText('2')
  await expect(row.getByLabel('상품 금액')).toHaveText('20,000원')
  await expect(otherRow.getByLabel('상품 금액')).toHaveText('11,000원')
  await expect(total).toHaveText((initialTotal + 11000).toLocaleString('ko-KR') + '원')
  await expect(row.getByRole('button', { name: '수량 줄이기' })).toBeEnabled()
  await row.getByRole('button', { name: '수량 줄이기' }).click()
  await expect(row.locator('output')).toHaveText('1')
  await expect(row.getByLabel('상품 금액')).toHaveText('10,000원')
  await expect(total).toHaveText((initialTotal + 1000).toLocaleString('ko-KR') + '원')
  await expect(row.getByRole('button', { name: '수량 줄이기' })).toBeDisabled()
  await row.getByRole('button', { name: '수량 늘리기' }).click()
  await expect(row.locator('output')).toHaveText('2')
  await page.screenshot({ path: 'test-artifacts/kind-cart-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: 'test-artifacts/kind-cart-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1280, height: 720 })
  await otherRow.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(otherRow).toHaveCount(0)
  await expect(total).toHaveText(initialTotal.toLocaleString('ko-KR') + '원')
  await page.getByLabel('전체 선택', { exact: true }).uncheck()
  await page.getByLabel(name + ' 선택', { exact: true }).check()
  await page.getByRole('link', { name: '선택 상품 주문', exact: true }).click()
  await expect(page.getByRole('heading', { name: '선택 상품 주문서', exact: true })).toBeVisible()
  await page.getByLabel('연락처', { exact: true }).fill('010-1234-5678')
  await page.getByLabel('상품별 주문과 통합 결제 금액을 확인했습니다').check()
  await page.getByRole('button', { name: '통합 주문 만들기', exact: true }).click()
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  const groupNumber = decodeURIComponent(new URL(page.url()).pathname.split('/').pop()!)
  const token = await bearer(request, 'user')
  const groupResponse = await request.get(
    `/api/commercecore/v1/order-sheets/${encodeURIComponent(groupNumber)}`,
    { headers: token },
  )
  expect(groupResponse.ok()).toBeTruthy()
  const group = await groupResponse.json()
  expect(group.payment.orderStatus).toBe('PAID')
  const history = await request.get('/api/commercecore/v1/orders', { headers: token })
  const orderNumber = (await history.json()).items.find(
    (o: { groupNumber: string; productName: string }) =>
      o.groupNumber === groupNumber && o.productName === name,
  ).orderNumber
  const saved = await request.get(
    `/api/commercecore/v1/orders/${encodeURIComponent(orderNumber)}`,
    { headers: token },
  )
  expect(saved.ok()).toBeTruthy()
  const order = await saved.json()
  expect(order.quantity).toBe(2)
  expect(order.totalAmount).toBe(20000)
  expect(order.status).toBe('PAID')
  const cart = await request.get('/api/commercecore/v1/cart/items', { headers: token })
  expect(
    (await cart.json()).some((item: { productId: number }) => item.productId === Number(productId)),
  ).toBeFalsy()
  await page
    .getByRole('link', { name: '마이페이지', exact: true })
    .filter({ visible: true })
    .first()
    .click()
  await page
    .getByRole('region', { name: '나의 쇼핑' })
    .getByRole('link', { name: /주문 내역/ })
    .click()
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible()
})

test('통합: 다른 회원은 남의 주문서를 조회할 수 없다', async ({ request }) => {
  const f = await fixture(request, false)
  const buyer = await signUpBuyer(request)
  const login = await request.post('/api/member/v1/auth/login', { data: buyer })
  expect(login.ok()).toBeTruthy()
  const headers = { Authorization: 'Bearer ' + (await login.json()).data.accessToken }
  const quote = await (
    await request.get('/api/commercecore/v1/orders/checkout', {
      headers,
      params: { productId: f.productId, quantity: 1 },
    })
  ).json()
  const created = await request.post('/api/commercecore/v1/order-sheets', {
    headers: { ...headers, 'X-Idempotency-Key': randomUUID() },
    data: {
      items: [{ skuId: quote.skuId, quantity: 1 }],
      buyerName: '유저',
      buyerPhone: '01012345678',
      expectedAmount: quote.payableAmount ?? quote.totalAmount,
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const path = `/api/commercecore/v1/order-sheets/${encodeURIComponent((await created.json()).order.orderNumber)}`
  expect((await request.get(path, { headers })).status()).toBe(200)
  expect((await request.get(path, { headers: f.headers })).status()).toBe(404)
})

test('통합: 직접 구매는 견적대로 주문서를 생성하고 인증 후 결제한다', async ({ page, request }) => {
  const f = await fixture(request)
  await page.goto(`/products/${f.productId}`)
  await page.getByRole('link', { name: '바로 구매', exact: true }).click()
  await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
  await page.getByLabel('아이디 또는 이메일').fill('user')
  await page.getByLabel('비밀번호', { exact: true }).fill('user')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '주문서', exact: true })).toBeVisible()
  await page.getByLabel('연락처', { exact: true }).fill('01012345678')
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  await page.getByRole('button', { name: '결제하기', exact: true }).click()
  await expect(page.getByText('결제 인증을 진행해 주세요', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  const number = new URL(page.url()).pathname.split('/').pop()!
  const saved = await request.get(`/api/commercecore/v1/order-sheets/${number}`, {
    headers: await bearer(request, 'user'),
  })
  const group = await saved.json()
  expect(group.order.items).toHaveLength(1)
  const order = group.order.items[0]
  expect(order.productName).toBe(f.name)
  expect(order.quantity).toBe(1)
  expect(order.totalAmount).toBe(10000)
})

test('통합: 선택한 본인 Cart 항목만 삭제한다', async ({ page, request }) => {
  const f = await fixture(request)
  await login(page)
  await openHomeProduct(page, request, f)
  await page.getByRole('button', { name: '장바구니 담기', exact: true }).click()
  await expect(page.getByText('장바구니에 담았어요.', { exact: true })).toBeVisible()
  await page
    .getByRole('navigation', { name: '계정 메뉴' })
    .getByRole('link', { name: '장바구니', exact: true })
    .click()
  const row = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: f.name, exact: true }) })
  await row.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(row).toHaveCount(0)
  const saved = await request.get('/api/commercecore/v1/cart/items', {
    headers: await bearer(request, 'user'),
  })
  expect(
    (await saved.json()).some(
      (item: { productId: number }) => item.productId === Number(f.productId),
    ),
  ).toBeFalsy()
})

test('실제 API: 두 상품을 한 번 결제하고 새로고침 후 주문·장바구니 결과를 확인한다', async ({
  page,
  request,
}) => {
  const [first, second] = await Promise.all([fixture(request), fixture(request)])
  const headers = await bearer(request, 'user')
  for (const product of [first, second]) {
    const response = await request.post('/api/commercecore/v1/cart/items', {
      headers,
      data: { productId: Number(product.productId), quantity: 1 },
    })
    expect(response.ok()).toBeTruthy()
  }
  await login(page)
  await page.goto('/cart')
  await page.getByLabel('전체 선택', { exact: true }).uncheck()
  await page.getByLabel(first.name + ' 선택', { exact: true }).check()
  await page.getByLabel(second.name + ' 선택', { exact: true }).check()
  await page.getByRole('link', { name: '선택 상품 주문', exact: true }).click()
  await expect(page.getByRole('heading', { name: '주문 상품 2개', exact: true })).toBeVisible()
  await page.getByLabel('연락처').fill('01012345678')
  await page.getByLabel('상품별 주문과 통합 결제 금액을 확인했습니다').check()
  await page.getByRole('button', { name: '통합 주문 만들기', exact: true }).click()
  await expect(page.getByRole('button', { name: '결제 인증하기', exact: true })).toBeVisible()
  let paymentStarts = 0
  page.on('request', (req) => {
    if (req.method() === 'POST' && /\/order-sheets\/[^/]+\/payment\/approval$/.test(req.url()))
      paymentStarts++
  })
  await page.getByRole('button', { name: '결제 인증하기', exact: true }).click()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({
    timeout: 30000,
  })
  const number = new URL(page.url()).pathname.split('/').pop()!
  await page.reload()
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible()
  const response = await request.get(`/api/commercecore/v1/order-sheets/${number}`, { headers })
  expect(response.ok()).toBeTruthy()
  const group = await response.json()
  expect(group.order.items).toHaveLength(2)
  expect(group.order.totalAmount).toBe(20000)
  expect(group.order.payableAmount).toBe(20000)
  expect(group.payment.orderStatus).toBe('PAID')
  expect(paymentStarts).toBe(1)
  const cartResponse = await request.get('/api/commercecore/v1/cart/items', { headers })
  expect(cartResponse.ok()).toBeTruthy()
  const cart = await cartResponse.json()
  expect(
    cart.some((item: { productId: number }) =>
      [Number(first.productId), Number(second.productId)].includes(item.productId),
    ),
  ).toBeFalsy()
  expect(
    (await request.get('/api/commercecore/v1/order-sheets/active', { headers })).status(),
  ).toBe(204)
})
