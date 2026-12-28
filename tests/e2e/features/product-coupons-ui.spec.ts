import { expect, test, type Page } from '@playwright/test'

const product = { productId: 1, name: '쿠폰 상품', description: '상품 설명', price: 10000, available: 5, salesStatus: 'ON_SALE', mainImageUrl: null }
const coupon = { couponId: 'coupon-a', name: '상품 할인 쿠폰', fixedDiscount: 3000, startsAt: '2020-01-01T00:00:00Z', endsAt: '2030-12-01T00:00:00Z', expiresAt: '2030-12-31T00:00:00Z', soldOut: false }
const memberCoupon = (status = 'AVAILABLE', couponId = 'coupon-a') => ({ id: `mine-${couponId}`, couponId, name: '상품 할인 쿠폰', fixedDiscount: 3000, status, claimedAt: '2026-01-01T00:00:00Z', skuIds: [101], expiresAt: coupon.expiresAt })
const accepted = '신청했어요. 발급되면 알림으로 알려드려요.'
const unavailable = '쿠폰 신청을 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.'
async function fixture(page: Page, options: { status?: string; soldOut?: boolean; noCoupons?: boolean; mineFailure?: boolean; productFailure?: boolean; secondPage?: boolean; claimFailure?: boolean; holdClaim?: Promise<void>; notIssuedYet?: boolean; unavailableOnce?: boolean; alreadyIssued?: boolean } = {}) {
  let claims = 0
  let failed = !!options.mineFailure
  let received = false
  let requested = false
  let gone = false
  const pages: string[] = []
  await page.route(/\/api\/(member|catalog|commercecore|live|notification)\//, async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname
    if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'token', refreshToken: 'refresh' } } })
    if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: 'buyer', displayName: '회원', email: 'buyer@test.dev', roles: ['USER'] } } })
    if (path.endsWith('/unread-count')) return route.fulfill({ json: { unreadCount: 0 } })
    if (path.endsWith('/catalog/v1/products')) return route.fulfill({ json: { items: [product], nextCursor: null, hasNext: false } })
    if (path.endsWith('/catalog/v1/products/1')) return route.fulfill({ json: product })
    if (path.endsWith('/products/1/coupons')) return options.productFailure ? route.fulfill({ status: 503 }) : route.fulfill({ json: options.noCoupons || gone ? [] : [{ ...coupon, soldOut: !!options.soldOut }] })
    if (path.endsWith('/me/coupons')) {
      pages.push(url.searchParams.get('page') ?? '0')
      if (failed) return route.fulfill({ status: 503 })
      const items = options.secondPage && url.searchParams.get('page') === '0'
        ? Array.from({ length: 20 }, (_, i) => memberCoupon('AVAILABLE', `other-${i}`))
        : options.status || received ? [memberCoupon(options.status)] : []
      return route.fulfill({ json: items })
    }
    if (path.endsWith('/coupon-a/claims')) {
      claims++
      await options.holdClaim
      if (options.claimFailure) { gone = true; return route.fulfill({ status: 409, json: { success: false, data: null, error: { code: 'COUPON_NOT_CLAIMABLE', message: '발급 수량이 소진됐어요.' } } }) }
      if (options.unavailableOnce && claims === 1) return route.fulfill({ status: 503, json: { success: false, data: null, error: { code: 'COUPON_CLAIM_UNAVAILABLE', message: unavailable } } })
      // 수량 확인을 못 쓰는 서버는 접수 대신 이미 받은 쿠폰을 준다. 응답만으로 바뀌는지 보려고 내 쿠폰 조회에는 넣지 않는다.
      if (options.alreadyIssued) return route.fulfill({ json: { success: true, data: memberCoupon(), error: null } })
      const again = requested
      requested = true; received = !options.notIssuedYet
      return route.fulfill({ status: again ? 200 : 202, json: { success: true, data: { couponId: 'coupon-a', status: again ? 'ALREADY_REQUESTED' : 'ACCEPTED' }, error: null } })
    }
    if (path.endsWith('/broadcasts')) return route.fulfill({ json: { content: [], number: 0, size: 3, totalElements: 0, totalPages: 0 } })
    return route.fulfill({ status: 404 })
  })
  return { claims: () => claims, pages, recover: () => { failed = false } }
}
async function login(page: Page) {
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('buyer@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
}

test('목록의 쿠폰 표시에서 상세의 로그인·받기 안내로 이어진다', async ({ page }) => {
  await fixture(page)
  await page.goto('/?q=쿠폰')
  const item = page.locator('#products').getByRole('link', { name: /쿠폰 상품/ })
  await expect(item.getByText('쿠폰', { exact: true })).toBeVisible()
  await item.click()
  const region = page.getByRole('region', { name: '상품 쿠폰' })
  await expect(region.getByText('3,000원 할인', { exact: true })).toBeVisible()
  await expect(region.getByText(/^적용가 7,000원 · .*까지 받기$/)).toBeVisible()
  await expect(region.getByText(/일부 옵션 제외/)).toHaveCount(0) // 적용 옵션은 받기 전에는 알 수 없다
  await expect(region.getByRole('link', { name: '로그인하고 쿠폰 받기' })).toHaveAttribute('href', '/login')
})

test('접수한(202) 쿠폰이 발급됐으면 내 쿠폰을 다시 조회해 받기 완료로 바꾸고 다시 받지 않는다', async ({ page }) => {
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  const api = await fixture(page, { holdClaim: held })
  await login(page); await page.goto('/products/1')
  await page.getByRole('button', { name: '쿠폰 받기', exact: true }).click()
  await expect(page.getByRole('button', { name: '받는 중…' })).toBeDisabled()
  release()
  await expect(page.getByText(accepted, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '받기 완료' })).toBeDisabled()
  expect(api.claims()).toBe(1)
  await page.reload()
  await expect(page.getByRole('button', { name: '받기 완료' })).toBeDisabled()
  expect(api.claims()).toBe(1)
})

test('접수한 쿠폰이 아직 발급되지 않았으면 신청함으로 잠그고, 새로 열어 다시 누르면(200) 이미 신청했다고 알린다', async ({ page }) => {
  const api = await fixture(page, { notIssuedYet: true })
  await login(page); await page.goto('/products/1')
  const claim = page.getByRole('button', { name: '쿠폰 받기', exact: true })
  await expect(claim).toBeEnabled()
  const lookups = api.pages.length
  await claim.click()
  await expect(page.getByText(accepted, { exact: true })).toBeVisible()
  await expect.poll(() => api.pages.length).toBeGreaterThan(lookups) // 보유 여부는 내 쿠폰을 다시 조회해 확인한다
  await expect(page.getByRole('button', { name: '신청함', exact: true })).toBeDisabled()
  await expect(claim).toHaveCount(0)
  await expect(page.getByRole('button', { name: '받기 완료' })).toHaveCount(0)
  expect(api.claims()).toBe(1)
  await page.reload()
  await claim.click()
  await expect(page.getByText('이미 신청한 쿠폰이에요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '신청함', exact: true })).toBeDisabled()
  expect(api.claims()).toBe(2)
})

test('신청을 접수하지 못하면(503) 서버 문구를 보여 주고 같은 쿠폰을 다시 신청할 수 있다', async ({ page }) => {
  const api = await fixture(page, { unavailableOnce: true, notIssuedYet: true })
  await login(page); await page.goto('/products/1')
  const claim = page.getByRole('button', { name: '쿠폰 받기', exact: true })
  await claim.click()
  await expect(page.getByText(unavailable, { exact: true })).toBeVisible()
  await expect(claim).toBeEnabled()
  await claim.click()
  await expect(page.getByText(accepted, { exact: true })).toBeVisible()
  await expect(page.getByText(unavailable, { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '신청함', exact: true })).toBeDisabled()
  expect(api.claims()).toBe(2)
})

test('접수 대신 이미 받은 쿠폰이 오면(200) 그 응답으로 받기 완료로 바꾼다', async ({ page }) => {
  const api = await fixture(page, { alreadyIssued: true })
  await login(page); await page.goto('/products/1')
  await page.getByRole('button', { name: '쿠폰 받기', exact: true }).click()
  await expect(page.getByText('쿠폰을 받았어요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '받기 완료' })).toBeDisabled()
  expect(api.claims()).toBe(1)
})

for (const [status, label] of [['AVAILABLE', '받기 완료'], ['RESERVED', '주문에 적용 중'], ['USED', '사용 완료'], ['EXPIRED', '기간 만료']]) {
  test(`보유 쿠폰 ${status} 상태를 표시하고 다시 받지 않는다`, async ({ page }) => {
    const api = await fixture(page, { status, soldOut: true })
    await login(page); await page.goto('/products/1')
    await expect(page.getByRole('button', { name: label })).toBeDisabled()
    await expect(page.getByRole('button', { name: '쿠폰 받기', exact: true })).toHaveCount(0)
    expect(api.claims()).toBe(0)
  })
}

test('보유 쿠폰 다음 페이지까지 확인해 이미 받은 쿠폰을 구분한다', async ({ page }) => {
  const api = await fixture(page, { secondPage: true, status: 'AVAILABLE' })
  await login(page); await page.goto('/products/1')
  await expect(page.getByRole('button', { name: '받기 완료' })).toBeDisabled()
  expect(api.pages).toContain('1')
  expect(api.claims()).toBe(0)
})

test('보유 조회 실패를 미보유로 처리하지 않고 재조회 후 받기를 허용한다', async ({ page }) => {
  const api = await fixture(page, { mineFailure: true })
  await login(page); await page.goto('/products/1')
  await expect(page.getByText('받은 쿠폰을 확인하지 못했어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '쿠폰 받기', exact: true })).toBeDisabled()
  api.recover(); await page.getByRole('button', { name: '다시 확인', exact: true }).click()
  await expect(page.getByRole('button', { name: '쿠폰 받기', exact: true })).toBeEnabled()
  expect(api.claims()).toBe(0)
})

test('수량 소진과 발급 거절을 알리고, 상품 쿠폰이 없으면 구역을 숨긴다', async ({ page }) => {
  await fixture(page, { soldOut: true })
  await page.goto('/products/1')
  await expect(page.getByRole('button', { name: '수량 소진', exact: true })).toBeDisabled()
  await fixture(page, { noCoupons: true }); await page.reload()
  await expect(page.getByRole('heading', { name: '쿠폰 상품' })).toBeVisible()
  await expect(page.getByRole('region', { name: '상품 쿠폰' })).toHaveCount(0)
  const api = await fixture(page, { claimFailure: true })
  await login(page); await page.goto('/products/1')
  await page.getByRole('button', { name: '쿠폰 받기', exact: true }).click()
  await expect(page.getByText('발급 수량이 소진됐어요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '상품 쿠폰' }).getByRole('article')).toHaveCount(0) // 상품 쿠폰을 다시 조회한다
  await expect(page.getByRole('button', { name: '받기 완료' })).toHaveCount(0)
  expect(api.claims()).toBe(1)
})


test('화면을 열어 둔 동안 사용 기한이 지나면 만료 상태로 갱신한다', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-17T00:00:00Z') })
  await fixture(page, { status: 'AVAILABLE' })
  await page.route('**/api/commercecore/v1/me/coupons?**', route => route.fulfill({ json: [{ ...memberCoupon(), expiresAt: '2026-10-17T00:00:03Z' }] }))
  await login(page); await page.goto('/products/1')
  await expect(page.getByRole('button', { name: '받기 완료' })).toBeVisible()
  await page.clock.fastForward(5000)
  await expect(page.getByRole('button', { name: '기간 만료' })).toBeDisabled()
})
