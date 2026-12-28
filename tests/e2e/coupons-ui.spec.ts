import { test, expect, type Page } from '@playwright/test'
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
    await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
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

const policy = (id: number) => ({ id: String(id), name: `쿠폰 ${id}`, fixedDiscount: 1000, remaining: 5, endsAt: '2030-01-01T00:00:00Z', expiresAt: '2030-01-02T00:00:00Z' })
type ClaimResponse = { status: number; json: unknown }
const receipt = (status: number, state: 'ACCEPTED' | 'ALREADY_REQUESTED'): ClaimResponse => ({ status, json: { success: true, data: { couponId: '21', status: state }, error: null } })
const refusal = (status: number, code: string, message: string): ClaimResponse => ({ status, json: { success: false, data: null, error: { code, message } } })
const unavailable = '쿠폰 신청을 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.'

/** 받을 수 있는 쿠폰 둘째 페이지(쿠폰 21)를 연다. 받기 요청에는 responses를 순서대로 준다. */
async function openSecondPage(page: Page, responses: ClaimResponse[]) {
  const pages: string[] = []; let claims = 0
  await page.route(/\/api\/(member|commercecore|notification)\//, async route => {
    const url = new URL(route.request().url()); const path = url.pathname
    if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'test-token', refreshToken: 'test-refresh' } } })
    if (path.endsWith('/members/me')) return route.fulfill({ json: { success: true, data: { memberId: 'buyer', displayName: '회원', email: 'user@test.dev', roles: ['USER'] } } })
    if (path.endsWith('/unread-count')) return route.fulfill({ json: { success: true, data: { unreadCount: 0 } } })
    if (path.endsWith('/me/coupons')) return route.fulfill({ json: [] })
    if (path.endsWith('/claims')) return route.fulfill(responses[claims++])
    if (path.endsWith('/coupons')) {
      const at = url.searchParams.get('page') ?? '0'; pages.push(at)
      return route.fulfill({ json: at === '0' ? Array.from({ length: 20 }, (_, i) => policy(i + 1)) : [policy(21)] })
    }
    return route.fulfill({ status: 404 })
  })
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('user@test.dev'); await page.getByLabel('비밀번호', { exact: true }).fill('password'); await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  await page.goto('/coupons'); await page.getByRole('button', { name: '받을 수 있는 쿠폰', exact: true }).click()
  await page.getByRole('button', { name: '다음', exact: true }).click()
  await expect(page.getByRole('heading', { name: '쿠폰 21', exact: true })).toBeVisible()
  pages.length = 0
  return { pages, claims: () => claims }
}

for (const [when, response, message] of [
  ['신청이 접수되면(202)', receipt(202, 'ACCEPTED'), '신청했어요. 발급되면 알림으로 알려드려요.'],
  ['이미 신청한 쿠폰이면(200)', receipt(200, 'ALREADY_REQUESTED'), '이미 신청한 쿠폰이에요.'],
  ['이미 받은 쿠폰이 오면(200)', { status: 200, json: { success: true, data: { id: 'mine-21', couponId: '21', name: '쿠폰 21', fixedDiscount: 1000, status: 'AVAILABLE', claimedAt: '2026-01-01T00:00:00Z', expiresAt: '2030-01-02T00:00:00Z', skuIds: [101] }, error: null } }, '쿠폰을 받았어요.'],
  ['받을 수 없는 쿠폰이면(409)', refusal(409, 'COUPON_NOT_CLAIMABLE', '발급 가능한 쿠폰이 없습니다.'), '발급 가능한 쿠폰이 없습니다.'],
] as const) {
  test(`둘째 페이지에서 ${when} 그에 맞게 안내하고 첫 페이지부터 다시 조회한다`, async ({ page }) => {
    const api = await openSecondPage(page, [response])
    await page.getByRole('button', { name: '쿠폰 받기', exact: true }).click()
    await expect(page.getByText(message, { exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: '쿠폰 1', exact: true })).toBeVisible()
    expect(new Set(api.pages)).toEqual(new Set(['0']))
    expect(api.claims()).toBe(1)
  })
}

test('신청을 접수하지 못하면(503) 서버 문구를 보여 주고 같은 쿠폰을 다시 신청할 수 있다', async ({ page }) => {
  const api = await openSecondPage(page, [refusal(503, 'COUPON_CLAIM_UNAVAILABLE', unavailable), receipt(202, 'ACCEPTED')])
  const claim = page.getByRole('button', { name: '쿠폰 받기', exact: true })
  await claim.click()
  await expect(page.getByText(unavailable, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '쿠폰 21', exact: true })).toBeVisible() // 접수되지 않았으니 목록을 그대로 둔다
  expect(api.pages).toEqual([])
  await expect(claim).toBeEnabled()
  await claim.click()
  await expect(page.getByText('신청했어요. 발급되면 알림으로 알려드려요.', { exact: true })).toBeVisible()
  await expect(page.getByText(unavailable, { exact: true })).toHaveCount(0)
  expect(api.claims()).toBe(2)
})
