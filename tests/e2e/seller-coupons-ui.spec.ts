import { test, expect } from '@playwright/test'

const sku = (skuId: number, value: string) => ({ skuId, options: [{ type: 'SIZE', value }], price: 1000, available: 1 })
const product = (productId: number, name: string, status: string, skus: unknown[]) => ({ productId, version: 1, name, description: '설명', category: null, mainImageUrl: '', status, skus })

test('상품 목록을 내린 뒤 네모를 누르면 누른 상품이 선택된다', async ({ page }) => {
  const names = Array.from({ length: 14 }, (_, i) => `상품 ${i + 1}번`)
  await page.route(/\/api\/(member|commercecore|catalog|notification)\//, route => {
    const path = new URL(route.request().url()).pathname
    if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } } })
    if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: '00000000-0000-0000-0000-000000000001', displayName: '판매자', email: 'seller@test.dev', roles: ['SELLER'] } } })
    if (path.endsWith('/unread-count')) return route.fulfill({ json: { success: true, data: { unreadCount: 0 } } })
    return route.fulfill({ json: { success: true, data: { items: names.map((name, i) => product(i + 1, name, 'ON_SALE', [{ skuId: i + 1, options: [], price: 1000, available: 1 }])), page: 0, size: 20, totalElements: names.length } } })
  })
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('seller@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password'); await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '상품 관리', exact: true })).toBeVisible()
  await page.goto('/seller/coupons/new')
  const boxes = page.locator('label', { hasText: /^상품 \d+번$/ }).locator('span[aria-hidden]')
  await boxes.last().scrollIntoViewIfNeeded()
  for (const name of names.slice(-4)) {
    const box = (await boxes.nth(names.indexOf(name)).boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(page.getByLabel(name, { exact: true })).toBeChecked()
  }
  await expect(page.getByRole('heading', { name: '적용 옵션 4개' })).toBeVisible()
})

test('상품을 고르면 모든 옵션이 선택되고, 뺀 옵션을 제외한 SKU로 쿠폰을 만든 뒤에는 조회만 한다', async ({ page }) => {
  let created: Record<string, unknown> | undefined
  await page.route(/\/api\/(member|commercecore|catalog|notification)\//, async route => {
    const request = route.request(); const path = new URL(request.url()).pathname
    if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } } })
    if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: '00000000-0000-0000-0000-000000000001', displayName: '판매자', email: 'seller@test.dev', roles: ['SELLER'] } } })
    if (path.endsWith('/unread-count')) return route.fulfill({ json: { success: true, data: { unreadCount: 0 } } })
    if (path.endsWith('/catalog/v1/seller/products')) return route.fulfill({ json: { success: true, data: { items: [product(1, '셔츠', 'ON_SALE', [sku(11, 'S'), sku(12, 'M'), sku(13, 'L')]), product(2, '모자', 'ON_SALE', [{ skuId: 21, options: [], price: 1000, available: 1 }]), product(3, '새 상품', 'READY', [sku(31, 'S')])], page: 0, size: 20, totalElements: 3 } } })
    if (path.endsWith('/seller/coupons') && request.method() === 'POST') { created = request.postDataJSON(); return route.fulfill({ status: 201, json: { ...created, id: '42', issuedCount: 0 } }) }
    if (path.endsWith('/seller/coupons')) return route.fulfill({ json: { items: [{ ...created, id: '42', issuedCount: 3 }], page: 0, size: 20, totalElements: 1 } })
    if (path.endsWith('/seller/coupons/42')) return route.fulfill({ json: { ...created, id: '42', issuedCount: 0 } })
    return route.fulfill({ status: 404 })
  })
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('seller@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password'); await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '상품 관리', exact: true })).toBeVisible()
  await page.goto('/seller/coupons/new')
  await page.getByLabel('쿠폰명', { exact: true }).fill('겨울 쿠폰')
  await page.getByLabel('할인 금액(원)').fill('1000'); await page.getByLabel('발급 수량(장)').fill('20')
  await page.getByLabel('발급 시작').fill('2030-01-01T10:00'); await page.getByLabel('발급 종료').fill('2030-01-02T10:00'); await page.getByLabel('사용 기한').fill('2030-01-03T10:00')
  await page.getByRole('button', { name: '쿠폰 만들기', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('쿠폰을 적용할 옵션을')
  expect(created).toBeUndefined()

  await expect(page.getByLabel('새 상품 (판매 준비 중)')).toBeDisabled()
  await page.getByLabel('셔츠', { exact: true }).check({ force: true })
  const options = page.getByRole('group', { name: '셔츠 옵션' })
  for (const name of ['S', 'M', 'L']) await expect(options.getByLabel(name, { exact: true })).toBeChecked()
  await options.getByLabel('M', { exact: true }).uncheck({ force: true })
  await page.getByLabel('모자', { exact: true }).check({ force: true })
  await expect(page.getByRole('heading', { name: '적용 옵션 3개' })).toBeVisible()
  await page.getByRole('button', { name: '쿠폰 만들기', exact: true }).click()
  await expect(page).toHaveURL(/\/seller\/coupons\/42$/)
  expect(created).toEqual({ name: '겨울 쿠폰', fixedDiscount: 1000, issuanceLimit: 20, startsAt: '2030-01-01T01:00:00.000Z', endsAt: '2030-01-02T01:00:00.000Z', expiresAt: '2030-01-03T01:00:00.000Z', skuIds: [11, 13, 21] })
  const targets = page.getByRole('region', { name: '적용 옵션 3개' })
  await expect(targets.getByRole('row', { name: /셔츠/ })).toContainText('S, L')
  await expect(targets.getByRole('row', { name: /모자/ })).toContainText('기본 옵션')
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '쿠폰 만들기', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: '쿠폰 목록' }).click()
  const row = page.getByRole('row', { name: /겨울 쿠폰/ })
  for (const text of ['1,000원', '3/20장', '발급 예정']) await expect(row).toContainText(text)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('할인 금액·발급 수량 칸 위에서 휠을 굴려도 친 값 그대로 등록하고, 잘못된 금액·수량은 등록하지 않는다', async ({ page }) => {
  const posts: Record<string, unknown>[] = []
  await page.route(/\/api\/(member|commercecore|catalog|notification)\//, route => {
    const request = route.request(); const path = new URL(request.url()).pathname
    if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } } })
    if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: '00000000-0000-0000-0000-000000000001', displayName: '판매자', email: 'seller@test.dev', roles: ['SELLER'] } } })
    if (path.endsWith('/unread-count')) return route.fulfill({ json: { success: true, data: { unreadCount: 0 } } })
    if (path.endsWith('/catalog/v1/seller/products')) return route.fulfill({ json: { success: true, data: { items: [product(2, '모자', 'ON_SALE', [{ skuId: 21, options: [], price: 1000, available: 1 }])], page: 0, size: 20, totalElements: 1 } } })
    if (request.method() === 'POST') posts.push(request.postDataJSON())
    return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: { ...posts[0], id: '42', issuedCount: 0 } })
  })
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('seller@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password'); await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '상품 관리', exact: true })).toBeVisible()
  await page.goto('/seller/coupons/new')
  await page.getByLabel('쿠폰명', { exact: true }).fill('휠 쿠폰')
  await page.getByLabel('발급 시작').fill('2030-01-01T10:00'); await page.getByLabel('발급 종료').fill('2030-01-02T10:00'); await page.getByLabel('사용 기한').fill('2030-01-03T10:00')
  await page.getByLabel('모자', { exact: true }).check({ force: true })
  const discount = page.getByLabel('할인 금액(원)'); const limit = page.getByLabel('발급 수량(장)')
  const submit = page.getByRole('button', { name: '쿠폰 만들기', exact: true })
  for (const [amount, count] of [['abc', '20'], ['1.5', '20'], [' ', '20'], ['5000', '1.5'], ['5000', '10001']]) {
    await discount.fill(amount); await limit.fill(count); await submit.click()
    await expect(page.getByRole('alert')).toContainText('할인 금액, 발급 수량(1~10,000장)')
  }
  for (const [box, value] of [[discount, '5000'], [limit, '20']] as const) {
    await box.fill(value); await box.hover(); await page.mouse.wheel(0, 400)
    await expect(box).toHaveValue(value)
  }
  await submit.click()
  await expect(page).toHaveURL(/\/seller\/coupons\/42$/)
  expect(posts).toEqual([expect.objectContaining({ fixedDiscount: 5000, issuanceLimit: 20 })])
})
