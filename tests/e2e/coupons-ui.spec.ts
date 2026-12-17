import { test, expect } from '@playwright/test'
for (const target of ['tab', 'page']) {
  test(`쿠폰 ${target === 'tab' ? '탭' : '페이지'} 조회 실패 시 이전 쿠폰과 수령 버튼을 숨기고 재시도한다`, async ({ page }) => {
    let failed = false; let recover = false
    const coupons = Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1), name: `이전 쿠폰 ${i}`, fixedDiscount: 1000, remaining: 5, endsAt: '2027-01-01T00:00:00Z', expiresAt: '2027-01-02T00:00:00Z' }))
    await page.route(/\/api\/(member|commercecore|notification)\//, async route => {
      const url = new URL(route.request().url()); const path = url.pathname
      if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } } })
      if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: '00000000-0000-0000-0000-000000000001', displayName: '회원', email: 'user@test.dev', roles: ['USER'] } } })
      if (path.endsWith('/unread-count')) return route.fulfill({ json: { success: true, data: { unreadCount: 0 } } })
      if (path.endsWith('/coupons')) {
        if (failed && !recover) return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE', message: '쿠폰 조회 실패' } })
        return route.fulfill({ json: failed || path.includes('/me/') ? [] : coupons })
      }
      return route.fulfill({ status: 404 })
    })
    await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('user@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password'); await page.getByRole('button', { name: '로그인', exact: true }).click()
    await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
    await page.goto('/coupons'); await page.getByRole('button', { name: '받을 수 있는 쿠폰', exact: true }).click()
    await expect(page.getByRole('heading', { name: '이전 쿠폰 0', exact: true })).toBeVisible()
    failed = true
    await page.getByRole('button', { name: target === 'tab' ? '내 쿠폰' : '다음', exact: true }).click()
    await expect(page.getByText('불러오지 못했어요', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: '이전 쿠폰 0', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '쿠폰 받기', exact: true })).toHaveCount(0)
    recover = true; await page.getByRole('button', { name: '다시 시도', exact: true }).click()
    await expect(page.getByText(target === 'tab' ? '보유한 쿠폰이 없어요' : '지금 받을 수 있는 쿠폰이 없어요', { exact: true })).toBeVisible()
  })
}

for (const claimable of [true, false]) {
  test(`둘째 페이지에서 쿠폰을 ${claimable ? '받으면' : '받지 못하면'} 안내하고 첫 페이지부터 다시 조회한다`, async ({ page }) => {
    const pages: string[] = []
    const coupon = (id: number) => ({ id: String(id), name: `쿠폰 ${id}`, fixedDiscount: 1000, remaining: 5, endsAt: '2030-01-01T00:00:00Z', expiresAt: '2030-01-02T00:00:00Z' })
    await page.route(/\/api\/(member|commercecore|notification)\//, async route => {
      const url = new URL(route.request().url()); const path = url.pathname
      if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } } })
      if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: 'buyer', displayName: '회원', email: 'user@test.dev', roles: ['USER'] } } })
      if (path.endsWith('/unread-count')) return route.fulfill({ json: { success: true, data: { unreadCount: 0 } } })
      if (path.endsWith('/me/coupons')) return route.fulfill({ json: [] })
      if (path.endsWith('/claims')) return claimable
        ? route.fulfill({ status: 201, json: { ...coupon(21), couponId: '21', status: 'AVAILABLE', claimedAt: '2026-01-01T00:00:00Z', skuIds: [101] } })
        : route.fulfill({ status: 409, json: { success: false, data: null, error: { code: 'COUPON_NOT_CLAIMABLE', message: '발급 가능한 쿠폰이 없습니다.' } } })
      if (path.endsWith('/coupons')) {
        const at = url.searchParams.get('page') ?? '0'; pages.push(at)
        return route.fulfill({ json: at === '0' ? Array.from({ length: 20 }, (_, i) => coupon(i + 1)) : [coupon(21)] })
      }
      return route.fulfill({ status: 404 })
    })
    await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('user@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password'); await page.getByRole('button', { name: '로그인', exact: true }).click()
    await expect(page.getByRole('heading', { name: '내 계정', exact: true })).toBeVisible()
    await page.goto('/coupons'); await page.getByRole('button', { name: '받을 수 있는 쿠폰', exact: true }).click()
    await page.getByRole('button', { name: '다음', exact: true }).click()
    await expect(page.getByRole('heading', { name: '쿠폰 21', exact: true })).toBeVisible()
    pages.length = 0
    await page.getByRole('button', { name: '쿠폰 받기', exact: true }).click()
    await expect(page.getByText(claimable ? '쿠폰을 받았어요. 내 쿠폰에서 확인하세요.' : '발급 가능한 쿠폰이 없습니다.', { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: '쿠폰 1', exact: true })).toBeVisible()
    expect(new Set(pages)).toEqual(new Set(['0']))
  })
}
