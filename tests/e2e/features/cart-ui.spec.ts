import { expect, test, type Page } from '@playwright/test'

// API 응답 fixture 로 화면 동작만 본다. 실제 백엔드 연동 검증이 아니다.
const shirt = { version: 3, name: '반팔 티셔츠', imageUrl: null, options: [{ type: 'COLOR', value: '흰색' }, { type: 'SIZE', value: 'M' }] }
const item = (skuId: number, values: object = {}) => ({ skuId, productId: 8, quantity: 2, unitPrice: 10000, available: 5, sellerId: '00000000-0000-4000-8000-000000000001', originalPrice: null, brandName: '드넬', status: 'ORDERABLE', product: shirt, ...values })
type Item = ReturnType<typeof item>
const detail = {
  productId: 8, version: 3, name: '반팔 티셔츠', description: '면 100%', mainImageUrl: null, price: 10000, salesStatus: 'ON_SALE', available: 8,
  skus: [{ skuId: 101, options: [{ type: 'COLOR', value: '흰색' }], price: 10000 }, { skuId: 102, options: [{ type: 'COLOR', value: '검정' }], price: 12000 }],
}

async function setup(page: Page, initial: Item[]) {
  const state = { items: initial, unavailable: false, writes: [] as unknown[] }
  await page.route(/\/api\/(member|catalog|commercecore|live|notification)\//, async route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method()
    const json = (data: unknown, status = 200) => route.fulfill({ status, json: { success: true, data, error: null } })
    const fail = (status: number, code: string, message: string) => route.fulfill({ status, json: { success: false, data: null, error: { code, message, requestId: 'r' } } })
    if (path.includes('/auth/')) return json({ accessToken: 'token', refreshToken: 'refresh' })
    if (path.endsWith('/members/me')) return json({ memberId: 'buyer', displayName: '회원', email: 'buyer@test.dev', roles: ['USER'] })
    if (path.endsWith('/catalog/v1/products/8')) return json(detail)
    if (path.endsWith('/catalog/v1/products/9')) return json({ ...detail, productId: 9, version: null, skus: [] })
    if (/\/products\/\d+\/coupons$/.test(path)) return json([])
    const sku = Number(path.match(/\/cart\/items(?:\/(\d+))?$/)?.[1])
    if (!path.includes('/cart/items')) return route.fulfill({ status: 404 })
    if (method === 'GET') return state.unavailable ? fail(503, 'SERVICE_UNAVAILABLE', '잠시 후 다시 시도해 주세요.') : json({ items: state.items })
    const body = request.postDataJSON()
    state.writes.push([method, sku || null, body])
    if (method === 'POST') {
      if (state.items.some(row => row.skuId === body.skuId)) return fail(409, 'ALREADY_IN_CART', '이미 장바구니에 담은 상품입니다.')
      state.items = [item(body.skuId, { quantity: body.quantity }), ...state.items]
      return json(body, 201)
    }
    if (method === 'PATCH') {
      state.items = state.items.map(row => row.skuId === sku ? { ...row, quantity: body.quantity, status: body.quantity > row.available ? 'OUT_OF_STOCK' : 'ORDERABLE' } : row)
      return json({ skuId: sku, quantity: body.quantity })
    }
    state.items = state.items.filter(row => row.skuId !== sku)
    return route.fulfill({ status: 204 })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  return state
}
const color = (page: Page) => page.getByRole('combobox', { name: '색상' })
const inCart = (page: Page) => page.getByRole('group', { name: '장바구니에 담은 수량' })
const add = (page: Page) => page.getByRole('button', { name: '장바구니 담기', exact: true })

test('상세는 고른 SKU를 담고, 이미 담은 SKU면 수량 조절과 삭제를 보여 준다', async ({ page }) => {
  const api = await setup(page, [])
  await page.goto('/products/8')
  await expect(add(page)).toBeDisabled()
  await color(page).selectOption('검정')
  await expect(page.getByText('12,000원', { exact: true })).toBeVisible()
  await add(page).click()
  await expect(inCart(page).locator('output')).toHaveText('1')
  await expect(add(page)).toHaveCount(0)
  await inCart(page).getByRole('button', { name: '수량 늘리기' }).click()
  await expect(inCart(page).locator('output')).toHaveText('2')
  // 옵션을 바꾸면 그 SKU 를 기준으로 다시 판단한다.
  await color(page).selectOption('흰색')
  await expect(add(page)).toBeEnabled()
  await expect(inCart(page)).toHaveCount(0)
  await color(page).selectOption('검정')
  await inCart(page).getByRole('button', { name: '삭제' }).click()
  await expect(add(page)).toBeEnabled()
  expect(api.writes).toEqual([['POST', null, { skuId: 102, quantity: 1 }], ['PATCH', 102, { quantity: 2 }], ['DELETE', 102, null]])
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('다른 기기에서 먼저 담은 SKU면 서버 수량을 유지한 채 수량 조절로 바꾼다', async ({ page }) => {
  const api = await setup(page, [])
  await page.goto('/products/8')
  await color(page).selectOption('흰색')
  await expect(add(page)).toBeEnabled()
  api.items = [item(101, { quantity: 4 })]
  await add(page).click()
  await expect(page.getByText('이미 장바구니에 담은 상품이에요. 담은 수량을 확인해 주세요.')).toBeVisible()
  await expect(inCart(page).locator('output')).toHaveText('4')
})

test('버전과 SKU가 없는 이전 상품은 구매할 수 없다', async ({ page }) => {
  await setup(page, [])
  await page.goto('/products/9')
  await expect(page.getByRole('button', { name: '구매할 수 없어요', exact: true })).toBeDisabled()
  await expect(add(page)).toHaveCount(0)
})

test('장바구니는 주문할 수 있는 상품만 고르고, 재고를 넘긴 상품은 수량을 줄이면 고를 수 있다', async ({ page }) => {
  const api = await setup(page, [
    item(101), item(102, { quantity: 3, available: 2, status: 'OUT_OF_STOCK', product: { ...shirt, name: '재고 부족 상품' } }),
    item(103, { status: 'NOT_ORDERABLE', product: null }),
  ])
  await page.goto('/cart')
  const total = page.getByRole('region', { name: '장바구니 합계' })
  const order = total.getByRole('link', { name: /주문하기$/ })
  await expect(total).toContainText('1개 주문하기')
  await expect(total).toContainText('20,000원')
  await expect(order).toHaveAttribute('href', '/checkout/cart?skuIds=101')
  const gone = page.getByRole('region', { name: '조회할 수 없는 상품' })
  await expect(gone.getByRole('checkbox')).toBeDisabled()
  await expect(gone.getByRole('button', { name: '수량 줄이기' })).toBeDisabled()
  const short = page.getByRole('region', { name: '재고 부족 상품' })
  await expect(short.getByRole('checkbox')).toBeDisabled()
  await expect(short.getByText('재고가 2개 남았어요. 수량을 줄여 주세요.')).toBeVisible()
  await short.getByRole('button', { name: '수량 줄이기' }).click()
  await short.getByRole('checkbox').check()
  await expect(total).toContainText('40,000원')
  await expect(order).toHaveAttribute('href', '/checkout/cart?skuIds=101%2C102')
  await gone.getByRole('button', { name: '삭제' }).click()
  await expect(gone).toHaveCount(0)
  expect(api.writes).toEqual([['PATCH', 102, { quantity: 2 }], ['DELETE', 103, null]])
})

test('상품 정보를 확인할 수 없으면 빈 장바구니 대신 다시 시도를 안내한다', async ({ page }) => {
  const api = await setup(page, [item(101)])
  api.unavailable = true
  await page.goto('/cart')
  await expect(page.getByText('불러오지 못했어요', { exact: true })).toBeVisible()
  await expect(page.getByText('잠시 후 다시 시도해 주세요.', { exact: true })).toBeVisible()
  await expect(page.getByText('장바구니가 비어 있어요')).toHaveCount(0)
  api.unavailable = false
  await page.getByRole('button', { name: '다시 시도' }).click()
  await expect(page.getByRole('heading', { name: '반팔 티셔츠' })).toBeVisible()
})

test('휴대폰 폭에서도 수량 + 버튼이 금액에 가리지 않고 눌린다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await setup(page, [item(101), item(102, { originalPrice: 15000, product: { ...shirt, name: '할인 상품' } })])
  await page.goto('/cart')
  for (const name of ['반팔 티셔츠', '할인 상품']) {
    const row = page.getByRole('region', { name, exact: true })
    await row.getByRole('button', { name: '수량 늘리기' }).click({ timeout: 5000 })
    await expect(row.locator('output')).toHaveText('3')
  }
  expect(api.writes).toEqual([['PATCH', 101, { quantity: 3 }], ['PATCH', 102, { quantity: 3 }]])
})
