import { expect, test, type Page } from '@playwright/test'
import { item, order } from '../support/fakeOrders'

async function setup(page: Page, role = 'USER', failing: string[] = []) {
  let displayName = '쇼핑라이브'
  let failLogin = false
  let failName = false
  let wrongPassword = false
  let withdrawals = 0
  await page.route(/\/api\/(member|notification|catalog|commercecore|live)\//, route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/auth/login') && failLogin) return route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED', message: '아이디와 비밀번호를 확인해 주세요.' } })
    if (path.includes('/auth/')) return route.fulfill({ json: { success: true, data: { accessToken: 'token', refreshToken: 'refresh' } } })
    if (path.endsWith('/members/me')) {
      if (request.method() === 'PATCH') {
        if (failName) return route.fulfill({ status: 500, json: { message: '이름 저장에 실패했어요.' } })
        displayName = request.postDataJSON().displayName
      }
      if (request.method() === 'DELETE') {
        if (wrongPassword) return route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED', message: '비밀번호가 올바르지 않아요.' } })
        withdrawals++; return route.fulfill({ status: 204 }) }
      return route.fulfill({ json: { success: true, data: { memberId: '1', email: 'user@test.dev', displayName, roles: [role] } } })
    }
    if (failing.some(part => path.endsWith(part))) return route.fulfill({ status: 500, json: { message: '실패' } })
    if (path.endsWith('/notifications/unread-count')) return route.fulfill({ json: { unreadCount: 2 } })
    if (path.endsWith('/me/coupons')) return route.fulfill({ json: { success: true, data: [
      { id: 'a', couponId: 'c', name: '쿠폰', fixedDiscount: 1000, status: 'AVAILABLE', claimedAt: '2026-12-01T00:00:00Z', expiresAt: '2027-12-01T00:00:00Z', skuIds: [] },
      { id: 'e', couponId: 'c', name: '쿠폰', fixedDiscount: 1000, status: 'AVAILABLE', claimedAt: '2026-01-01T00:00:00Z', expiresAt: '2026-02-01T00:00:00Z', skuIds: [] },
      { id: 'b', couponId: 'c', name: '쿠폰', fixedDiscount: 1000, status: 'USED', claimedAt: '2026-12-01T00:00:00Z', expiresAt: '2027-12-01T00:00:00Z', skuIds: [] },
    ] } })
    if (path.endsWith('/v1/orders')) return route.fulfill({ json: { success: true, data: { items: [
      { ...order('PG-1', { status: 'PAID', items: [item(1), item(2)] }), totalAmount: 20000, discountAmount: 0, paymentAmount: 20000 },
    ], page: 0, size: 5, totalElements: 1, totalPages: 1 } } })
    if (path.includes('/seller/products')) return route.fulfill({ json: { items: [], page: 0, size: 20, totalElements: 0, totalPages: 0 } })
    return route.fulfill({ status: 404 })
  })
  return { loginFails: (v: boolean) => { failLogin = v }, nameFails: (v: boolean) => { failName = v }, wrongPasswordOnWithdraw: (v: boolean) => { wrongPassword = v }, withdrawals: () => withdrawals }
}
async function login(page: Page) {
  await page.getByLabel('아이디 또는 이메일').fill('user@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
}

test('로그인 비밀번호 표시와 오류 복구 후 원래 요청한 화면으로 이동한다', async ({ page }) => {
  const api = await setup(page)
  await page.goto('/account')
  await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: '비밀번호 표시' }).click()
  await expect(page.getByLabel('비밀번호', { exact: true })).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: '비밀번호 숨기기' }).click()
  api.loginFails(true)
  await login(page)
  await expect(page.getByRole('alert')).toContainText('아이디와 비밀번호를 확인해 주세요.')
  await expect(page.getByLabel('아이디 또는 이메일')).toHaveValue('user@test.dev')
  api.loginFails(false)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('region', { name: '내 프로필' })).toContainText('쇼핑라이브님')
})

test('마이페이지 메뉴 링크와 요약·최근 주문을 보여 준다', async ({ page }) => {
  await setup(page)
  await page.goto('/login'); await login(page)
  const menu = page.getByRole('navigation', { name: '마이페이지 메뉴' })
  for (const [name, href] of [['주문 내역', '/orders/lookup'], ['취소·환불 내역', '/orders/claims'], ['장바구니', '/cart'], ['알림 신청 목록', '/notifications/subscriptions'], ['알림함', '/notifications'], ['쿠폰함', '/coupons']]) {
    await expect(menu.getByRole('link', { name, exact: true })).toHaveAttribute('href', href)
  }
  const summary = page.getByLabel('요약')
  await expect(summary).toContainText('사용 가능한 쿠폰1장')
  await expect(summary).toContainText('안 읽은 알림2건')
  await expect(page.getByRole('listitem').filter({ hasText: '결제 대기' })).toBeVisible()
  const recent = page.getByRole('region', { name: '최근 주문' })
  await expect(recent).toContainText('상품 1 외 1건')
  await expect(recent).toContainText('20,000원')
  await expect(recent).toContainText('결제 완료')
  await expect(recent.getByRole('link', { name: /상품 1/ })).toHaveAttribute('href', '/order-sheets/PG-1')
  await expect(recent.getByRole('link', { name: '더보기' })).toHaveAttribute('href', '/orders/lookup')
})

test('마이페이지는 한 API가 실패해도 나머지를 보여 준다', async ({ page }) => {
  await setup(page, 'USER', ['/notifications/unread-count', '/v1/orders'])
  await page.goto('/login'); await login(page)
  const summary = page.getByLabel('요약')
  await expect(summary).toContainText('사용 가능한 쿠폰1')
  await expect(summary).toContainText('안 읽은 알림-')
  await expect(page.getByText('최근 주문을 불러오지 못했어요.')).toBeVisible()
})

test('마이페이지에서 이름 변경 성공·실패를 구분하고 탈퇴 취소는 요청을 보내지 않는다', async ({ page }) => {
  const api = await setup(page)
  await page.goto('/login'); await login(page)
  const menu = page.getByRole('navigation', { name: '마이페이지 메뉴' })
  await expect(menu.getByRole('link', { name: '판매자 센터' })).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: '이름 변경', exact: true }).click()
  await expect(page.getByLabel('변경할 이름')).toHaveValue('쇼핑라이브')
  await expect(page.getByRole('button', { name: '이름 저장' })).toBeDisabled()
  await page.getByLabel('변경할 이름').fill('새 이름')
  api.nameFails(true)
  await page.getByRole('button', { name: '이름 저장' }).click()
  await expect(page.getByRole('alert')).toContainText('이름 저장에 실패했어요.')
  api.nameFails(false)
  await page.getByRole('button', { name: '이름 저장' }).click()
  await expect(page.getByRole('region', { name: '내 프로필' })).toContainText('새 이름님')
  await expect(page.getByText('이름을 변경했어요.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '회원 탈퇴', exact: true }).click()
  await page.getByLabel('현재 비밀번호').fill('password')
  await page.getByRole('button', { name: '취소', exact: true }).click()
  await expect(page.getByLabel('현재 비밀번호')).not.toBeVisible()
  await expect(page.getByRole('region', { name: '회원 탈퇴' })).toHaveCount(0)
  expect(api.withdrawals()).toBe(0)
})

test('판매자 마이페이지에서 판매자 센터와 세션 관리를 제공한다', async ({ page }, testInfo) => {
  await setup(page, 'SELLER')
  await page.goto('/login'); await login(page)
  await expect(page).toHaveURL(/\/seller\/products$/)
  await page.goto('/seller')
  await expect(page).toHaveURL(/\/seller\/products$/)
  const menu = [['상품 관리', 'products'], ['쿠폰 관리', 'coupons']]
  const liveEnabled = testInfo.project.metadata.liveEnabled
  expect(typeof liveEnabled, 'Playwright 프로젝트의 기대 방송 모드').toBe('boolean')
  if (liveEnabled) menu.push(['방송 관리', 'lives'])
  else await expect(page.getByRole('link', { name: '방송 관리', exact: true })).toHaveCount(0)
  for (const [name, path] of menu) {
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('href', `/seller/${path}`)
  }
  await page.goto('/account')
  await expect(page.getByRole('navigation', { name: '마이페이지 메뉴' }).getByRole('link', { name: '판매자 센터' })).toHaveAttribute('href', '/seller/products')
  await expect(page.getByRole('button', { name: '모든 기기에서 로그아웃', exact: true })).toBeVisible()
})

for (const [path, heading] of [
  ['/seller/products/new', '상품 등록'],
  ['/seller/lives/new', '방송 등록'],
  ['/seller/coupons/new', '쿠폰 만들기'],
]) {
  test(`판매자 로그인 후 요청한 ${path} 화면으로 복귀한다`, { tag: path.startsWith('/seller/lives') ? '@live' : [] }, async ({ page }) => {
    await setup(page, 'SELLER')
    await page.goto(path)
    await expect(page).toHaveURL(/\/login$/)
    await login(page)
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
  })
}

test('일반 회원은 seller 경로에서도 판매자 화면에 접근할 수 없다', async ({ page }) => {
  await setup(page)
  await page.goto('/login'); await login(page)
  await expect(page).toHaveURL(/\/account$/)
  await page.goto('/seller/products')
  await expect(page.getByText('판매자만 접근할 수 있어요.', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: '상품 관리', exact: true })).not.toBeVisible()
})

test('탈퇴 비밀번호가 틀려 401 이 와도 로그인 상태를 유지하고 오류를 보여 준다', async ({ page }) => {
  const api = await setup(page)
  await page.goto('/login'); await login(page)
  api.wrongPasswordOnWithdraw(true)
  await page.getByRole('button', { name: '회원 탈퇴', exact: true }).click()
  await page.getByLabel('현재 비밀번호').fill('wrong')
  await page.getByRole('button', { name: '탈퇴 확정' }).click()
  await expect(page.getByRole('alert').filter({ hasText: '비밀번호가 올바르지 않아요.' })).toBeVisible()
  await expect(page).not.toHaveURL(/\/login/)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
})

for (const outage of ['503', '무응답']) {
  test(`회원 서버가 ${outage}이면 공개 화면은 열고 로그인이 필요한 화면에서만 다시 확인한다`, async ({ page }) => {
    await setup(page)
    await page.goto('/account'); await login(page)
    await expect(page.getByRole('region', { name: '내 프로필' })).toBeVisible()
    let release = () => {}
    const held = new Promise<void>(resolve => { release = resolve })
    let down = true
    await page.route('**/api/member/v1/auth/refresh', async route => {
      if (down && outage === '503') return route.fulfill({ status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: '실패' } })
      if (down) await held
      return route.fallback()
    })
    await page.goto('/ranking')
    // 무응답이면 3초를 기다린 뒤에 화면이 열린다.
    await expect(page.getByRole('heading', { name: '랭킹', exact: true })).toBeVisible({ timeout: 10000 })
    await page.getByRole('link', { name: '마이페이지' }).first().click()
    await expect(page.getByText('로그인 상태를 확인하지 못했어요', { exact: true })).toBeVisible()
    await expect(page).toHaveURL(/\/account$/)
    down = false; release()
    if (outage === '503') await page.getByRole('button', { name: '다시 시도' }).click()
    await expect(page.getByRole('region', { name: '내 프로필' })).toBeVisible()
  })
}

test('회원 서버가 뒤늦게 로그인 만료로 답하면 다시 시도를 누르지 않아도 로그인 화면으로 보낸다', async ({ page }) => {
  await setup(page)
  await page.goto('/account'); await login(page)
  await expect(page.getByRole('region', { name: '내 프로필' })).toBeVisible()
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/member/v1/auth/refresh', async route => {
    await held
    return route.fulfill({ status: 401, json: { code: 'UNAUTHORIZED', message: '만료' } })
  })
  await page.goto('/account')
  await expect(page.getByText('로그인 상태를 확인하지 못했어요', { exact: true })).toBeVisible({ timeout: 10000 })
  release()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
})
