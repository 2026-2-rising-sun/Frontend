import { expect, test, type Locator, type Page } from '@playwright/test'
import { homeBanners } from '../../../scripts/mockBanners'

const products = [
  { productId: 1, name: '무선 헤드폰', description: '헤드폰 상품 설명\n두 번째 줄', price: 129000, available: 24, version: 4, skus: [{ skuId: 11, options: [], price: 129000 }], salesStatus: 'ON_SALE', mainImageUrl: '/fixtures/product-1.svg' },
  { productId: 2, name: '데일리 텀블러', description: '텀블러 상품 설명', price: 24000, available: 0, version: 1, skus: [{ skuId: 21, options: [], price: 24000, available: 0 }], salesStatus: 'SOLD_OUT', mainImageUrl: null },
  { productId: 3, name: '포터블 스피커', description: '스피커 상품 설명', price: 49000, available: 5, version: 1, skus: [{ skuId: 31, options: [], price: 49000 }], salesStatus: 'ON_SALE', mainImageUrl: '/fixtures/product-3.svg' },
]
async function setup(page: Page, options: { liveFailure?: boolean; linkedFailure?: boolean; upcomingOnly?: boolean; emptyLives?: boolean; readyFailure?: boolean; delayedMissingProduct?: Promise<void> } = {}) {
  const cart: unknown[] = []
  const claims: string[] = []
  const restocks: unknown[] = []
  const cursors: (string | null)[] = []
  const productRequests: URL[] = []
  let failCart = false
  let failLinked = !!options.linkedFailure
  const liveRequests: URL[] = []
  const ownedCoupons: unknown[] = []
  await page.route('**/fixtures/*.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="282" height="240"><rect width="282" height="240" fill="#e0f9d1"/></svg>' }))
  await page.route(/\/api\/(member|catalog|live|commercecore|notification)\//, async route => {
    const request = route.request()
    const url = new URL(request.url()), path = url.pathname
    const json = (value: unknown) => route.fulfill({ json: value })
    if (path.includes('/auth/')) return json({ success: true, data: { accessToken: 'token', refreshToken: 'refresh' } })
    if (path.endsWith('/members/me')) return json({ success: true, data: { memberId: 'user', email: 'user@test.dev', displayName: '회원', roles: ['USER'] } })
    if (/\/restock-alerts\/\d+$/.test(path) && request.method() === 'GET') return json({ subscribed: false })
    if (path.endsWith('/broadcasts/11/viewers')) return json({ broadcastId: 11, total: 2, measuredAt: new Date().toISOString(), expiresAfterSeconds: 60 })
    if (path.endsWith('/me/coupons')) return json(ownedCoupons)
    if (path.endsWith('/notifications/unread-count')) return json({ unreadCount: 0 })
    if (path.endsWith('/broadcasts/11/products')) return failLinked ? route.fulfill({ status: 503, json: { message: '방송 상품 조회 실패' } }) : json([products[2]])
    if (path.endsWith('/broadcasts/12/products')) return json([products[0]])
    if (path.endsWith('/broadcasts')) {
      liveRequests.push(url)
      if (options.liveFailure || (options.readyFailure && url.searchParams.get('status') === 'PREPARING')) return route.fulfill({ status: 503, json: { message: '방송 조회 실패' } })
      const content = options.emptyLives ? [] : [
        ...(!options.upcomingOnly ? [{ id: 11, title: '오늘의 라이브', status: 'LIVE', scheduledAt: '2026-10-17T19:00:00+09:00', playbackUrl: null }] : []),
        { id: 12, title: '다음 라이브', status: 'PREPARING', scheduledAt: '2026-10-18T20:00:00+09:00', playbackUrl: null },
      ].filter(live => live.status === url.searchParams.get('status'))
      return json({ content, number: 0, size: 3, totalElements: content.length, totalPages: content.length ? 1 : 0 })
    }
    if (path.endsWith('/catalog/v1/banners')) return json(homeBanners())
    if (path.endsWith('/catalog/v1/products')) {
      const cursor = url.searchParams.get('cursor'); cursors.push(cursor); productRequests.push(url)
      let items = products.filter(p => `${p.name} ${p.description}`.includes(url.searchParams.get('q') ?? '') && (!url.searchParams.has('status') || p.salesStatus === url.searchParams.get('status')))
      const sort = url.searchParams.get('sort')
      if (sort === 'PRICE_ASC' || sort === 'PRICE_DESC') items = items.toSorted((a, b) => sort === 'PRICE_ASC' ? a.price - b.price : b.price - a.price)
      return json({ items: cursor ? items.slice(2) : items.slice(0, 2), nextCursor: !cursor && items.length > 2 ? 2 : null, hasNext: !cursor && items.length > 2 })
    }
    if (/\/products\/\d+\/coupons$/.test(path)) return json(path.includes('/products/1/') ? [{ couponId: 'coupon-1', name: '라이브 쿠폰', fixedDiscount: 5000, startsAt: '2020-01-01T00:00:00Z', endsAt: '2030-10-31T23:59:59+09:00', expiresAt: '2030-11-07T23:59:59+09:00', soldOut: false }] : [])
    if (/\/catalog\/v1\/products\/\d+$/.test(path)) {
      const id = Number(path.split('/').pop())
      if (id === 99) { await options.delayedMissingProduct; return route.fulfill({ status: 404, json: { message: '상품을 찾을 수 없어요.' } }) }
      return json(products.find(p => p.productId === id))
    }
    if (path.endsWith('/cart/items') && request.method() === 'POST') {
      cart.push(request.postDataJSON())
      return failCart ? route.fulfill({ status: 409, json: { code: 'OUT_OF_STOCK', message: '재고가 부족해요.' } }) : json(request.postDataJSON())
    }
    if (path.endsWith('/cart/items')) return json({ items: [] })
    if (path.endsWith('/claims')) { claims.push(path); const coupon = { id: 'member-coupon-1', couponId: 'coupon-1', name: '라이브 쿠폰', fixedDiscount: 5000, status: 'AVAILABLE', claimedAt: new Date().toISOString(), skuIds: [101], expiresAt: '2030-11-07T23:59:59+09:00' }; ownedCoupons.push(coupon); return route.fulfill({ status: 202, json: { success: true, data: { couponId: 'coupon-1', status: 'ACCEPTED' }, error: null } }) }
    if (path.endsWith('/restock-alerts')) { restocks.push(request.postDataJSON()); return route.fulfill({ status: 204 }) }
    return route.fulfill({ status: 404 })
  })
  return { cart, claims, restocks, cursors, productRequests, liveRequests, recoverLinked: () => { failLinked = false }, failCart: () => { failCart = true } }
}
/** 메인 칸 */
/** 픽스처 방송(10월 17, 18일)이 이번 주에 들도록 고정하는 시각. 한국 시간 2026-10-17(토) 12:00 */
const FIXTURE_NOW = new Date('2026-10-17T12:00:00+09:00')
const exclusive = (page: Page) => page.getByRole('region', { name: '라이브 예고', exact: true })
const productLinks = (section: Locator) => section.locator('a[href^="/products/"]')
const ranking = (page: Page) => page.getByRole('region', { name: '인기템', exact: true })
async function login(page: Page) {
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('user@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
}

test('홈은 실제 연결 상품 사진을 사용하고 검색 결과는 무한 스크롤 커서 조회와 정렬을 유지한다', { tag: '@live' }, async ({ page }) => {
  const api = await setup(page)
  await page.goto('/')
  await expect(page.getByRole('region', { name: '진행 중인 방송' }).getByAltText('오늘의 라이브')).toHaveAttribute('src', '/fixtures/product-3.svg')
  await expect(page.locator('#products')).toHaveCount(0)
  const search = page.getByRole('searchbox', { name: '상품 검색' })
  await search.fill('상품'); await search.press('Enter')
  const section = page.locator('#products')
  // 목록 끝이 화면에 들어오면 버튼 없이 다음 묶음을 이어서 불러온다.
  await expect(productLinks(section)).toHaveCount(3)
  expect(api.cursors).toContain('2')
  await page.getByRole('combobox', { name: '정렬 기준' }).selectOption('PRICE_ASC')
  await expect(productLinks(section).first()).toContainText('데일리 텀블러')
  await page.getByRole('group', { name: '판매 상태' }).getByRole('button', { name: '판매 중', exact: true }).click()
  await expect(productLinks(section)).toHaveCount(2)
  await search.fill('스피커'); await search.press('Enter')
  await expect.poll(() => api.productRequests.at(-1)?.searchParams.get('q')).toBe('스피커')
  await expect(productLinks(section)).toHaveCount(1)
  await expect(section.getByRole('link', { name: /포터블 스피커/ })).toBeVisible()
  await page.getByRole('link', { name: 'BERRY ON 홈', exact: true }).click()
  await expect(section).toHaveCount(0)
  await expect(ranking(page)).toBeVisible()
})

test('방송 조회 장애는 기획전 배너와 상품 칸을 막지 않는다', { tag: '@live' }, async ({ page }) => {
  await setup(page, { liveFailure: true })
  await page.goto('/')
  await expect(productLinks(ranking(page))).toHaveCount(2)
  await expect(page.getByRole('region', { name: '진행 중인 방송' })).not.toBeVisible()
  await expect(page.getByRole('region', { name: /^기획전:/ }).first()).toBeVisible()
})

test('방송 상품 사진이 없어도 라이브 진입과 모바일 목록을 유지한다', { tag: '@live' }, async ({ page }) => {
  await setup(page, { linkedFailure: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page.getByRole('link', { name: '라이브 보러가기 →' })).toHaveAttribute('href', '/lives/11')
  await expect(productLinks(ranking(page))).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('상세는 쿠폰 수령·수량별 금액·장바구니 요청·구매 진입을 SKU로 연결한다', async ({ page }) => {
  const api = await setup(page)
  await login(page)
  await page.goto('/products/1')
  await page.getByRole('button', { name: '쿠폰 받기', exact: true }).click()
  expect(api.claims).toEqual(['/api/commercecore/v1/coupons/coupon-1/claims'])
  await expect(page.getByText('신청했어요. 발급되면 알림으로 알려드려요.')).toBeVisible()
  await page.getByRole('button', { name: '수량 늘리기' }).click()
  await expect(page.getByText('258,000원', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '바로 구매', exact: true })).toHaveAttribute('href', '/checkout?skuId=11&productVersion=4&quantity=2')
  await page.getByRole('button', { name: '장바구니 담기', exact: true }).click()
  await expect(page.getByText('장바구니에 담았어요.', { exact: true })).toBeVisible()
  expect(api.cart).toEqual([{ skuId: 11, quantity: 2 }])
  await page.setViewportSize({ width: 390, height: 844 })
  api.failCart()
  await page.getByRole('button', { name: '장바구니 담기', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('재고가 부족해요.')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const description = page.getByRole('region', { name: '상품 설명', exact: true })
  const actionTop = await page.getByRole('button', { name: '장바구니 담기', exact: true }).locator('..').locator('..').evaluate(el => el.getBoundingClientRect().top)
  expect(await description.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(actionTop)
})

test('품절 상품의 구매는 막고 재입고 알림은 SKU로 신청한다', async ({ page }) => {
  const api = await setup(page)
  await login(page)
  await page.goto('/products/2')
  await expect(page.getByRole('button', { name: '품절', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: '장바구니 담기', exact: true })).not.toBeVisible()
  await page.getByRole('button', { name: '재입고 알림 신청', exact: true }).click()
  await expect(page.getByText('재입고 알림 신청 완료', { exact: true })).toBeVisible()
  expect(api.restocks).toEqual([{ skuId: 21, productId: 2 }])
})

test('비회원 장바구니 진입은 로그인 후 같은 상품으로 돌아온다', async ({ page }) => {
  await setup(page)
  await page.goto('/products/1')
  await page.getByRole('button', { name: '장바구니 담기', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('아이디 또는 이메일').fill('user@test.dev')
  await page.getByLabel('비밀번호', { exact: true }).fill('password')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/products\/1$/)
})

test('다른 상품으로 이동하는 동안 이전 상품의 구매 버튼을 남기지 않는다', async ({ page }) => {
  let release!: () => void
  const delayed = new Promise<void>(resolve => { release = resolve })
  await setup(page, { delayedMissingProduct: delayed })
  await page.goto('/products/1')
  await expect(page.getByRole('link', { name: '바로 구매', exact: true })).toBeVisible()
  await page.evaluate(() => { window.history.pushState({}, '', '/products/99'); window.dispatchEvent(new PopStateEvent('popstate')) })
  await expect(page.getByRole('link', { name: '바로 구매', exact: true })).not.toBeVisible()
  release()
  await expect(page.getByText('찾을 수 없어요', { exact: true })).toBeVisible()
})


test('홈 구역은 요즘 주목 → 이 상품 어때요 → 브랜드 TOP 10 → 인기템 순서이고 브랜드 칩은 카테고리 브랜드 필터로 간다', { tag: '@live' }, async ({ page }) => {
  const api = await setup(page)
  await page.goto('/')
  const headings = page.locator('section h2').filter({ hasText: /^(요즘 주목 받는 상품|이 상품 어때요\?|주목해야 할 브랜드 TOP 10|인기템)$/ })
  await expect(headings).toHaveText(['요즘 주목 받는 상품', '이 상품 어때요?', '주목해야 할 브랜드 TOP 10', '인기템'])
  await expect(page.getByRole('region', { name: '라이브 예고', exact: true })).toHaveCount(0)
  const top = ranking(page)
  await expect(top.getByLabel('1위', { exact: true })).toBeVisible()
  await expect(top.getByRole('link', { name: '더보기' })).toHaveAttribute('href', '/ranking')
  expect(api.productRequests.some(url => url.searchParams.get('sort') === 'RANKING')).toBe(true)
  expect(api.productRequests.some(url => url.searchParams.get('sort') === 'LATEST')).toBe(true)
  await page.getByRole('region', { name: '주목해야 할 브랜드 TOP 10' }).getByRole('button', { name: /소담결/ }).click()
  await expect(page).toHaveURL(/\/categories\/beauty\?brand=%EC%86%8C%EB%8B%B4%EA%B2%B0$/)
})

test('검색창을 누르면 최근·급상승 검색어가 펼쳐지고 최근 검색어는 저장·삭제된다', { tag: '@live' }, async ({ page }) => {
  await setup(page)
  await page.goto('/')
  const search = page.getByRole('searchbox', { name: '상품 검색' })
  await search.click()
  const pop = page.getByRole('region', { name: '검색어 추천' })
  await expect(pop.getByText('최근 검색어가 없어요.')).toBeVisible()
  await expect(pop.getByRole('list').last().getByRole('listitem')).toHaveCount(10)
  await search.fill('스피커'); await search.press('Enter')
  await search.fill('헤드폰'); await search.press('Enter')
  await search.click()
  await expect(pop.getByRole('list').first().getByRole('listitem')).toHaveText(['헤드폰✕', '스피커✕'])
  await pop.getByRole('button', { name: '헤드폰 삭제' }).click()
  await expect(pop.getByRole('list').first().getByRole('listitem')).toHaveText(['스피커✕'])
  await pop.getByRole('button', { name: '전체 삭제' }).click()
  await expect(pop.getByText('최근 검색어가 없어요.')).toBeVisible()
  await page.locator('#product-heading').click() // 삭제 뒤에도 바깥을 누르면 닫힌다
  await expect(pop).toHaveCount(0)
})

test('진행 중인 방송이 없어도 예정 방송의 배너·추천·연결 상품을 보여준다', { tag: '@live' }, async ({ page }) => {
  await page.clock.setFixedTime(FIXTURE_NOW)
  await setup(page, { upcomingOnly: true })
  await page.goto('/')
  const hero = page.getByRole('region', { name: '추천 예정 방송', exact: true })
  await expect(hero).toContainText('방송 예정')
  await expect(hero.getByRole('link', { name: '방송 미리보기 →' })).toHaveAttribute('href', '/lives/12')
  await expect(page.getByRole('region', { name: '진행 중인 방송', exact: true })).toHaveCount(0)
})

test('방송이 없어도 두 줄 헤더는 검색·메뉴·모바일 폭을 유지한다', { tag: '@live' }, async ({ page }) => {
  await setup(page, { emptyLives: true })
  await page.goto('/')
  await expect(productLinks(ranking(page))).toHaveCount(2)
  await page.setViewportSize({ width: 1440, height: 1000 })
  const header = page.getByRole('banner')
  const search = header.getByRole('searchbox', { name: '상품 검색' })
  const nav = header.getByRole('navigation', { name: '주요 메뉴' })
  expect(await nav.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(await search.evaluate(el => el.getBoundingClientRect().bottom))
  await expect(header.getByRole('navigation', { name: '바로가기' }).getByRole('link', { name: '장바구니', exact: true })).toHaveAttribute('href', '/cart')
  await expect(nav.getByRole('link')).toHaveText(['오특', '라이브', '기획전', '식품', '생활', '가전', '뷰티', '패션', '유아동', '기타'])
  await search.fill('스피커'); await search.press('Enter')
  await expect(page).toHaveURL(/q=/)
  await expect(page.locator('#products').getByRole('link', { name: /포터블 스피커/ })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(nav.getByRole('link', { name: '라이브', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})


test('머리글이 주소로 바로 연 상품 설명의 제목을 가리지 않는다', async ({ page }) => {
  await setup(page)
  await page.route('**/api/catalog/v1/products/1', route => route.fulfill({ json: { ...products[0], description: '긴 상품 설명\n'.repeat(120) } }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/products/1')
  await expect(page.getByRole('heading', { name: '상품 설명', exact: true })).toBeVisible()
  await page.evaluate(() => { window.location.hash = 'product-description' })
  const headerBottom = await page.getByRole('banner').evaluate(el => el.getBoundingClientRect().bottom)
  const descriptionTop = await page.getByRole('heading', { name: '상품 설명', exact: true }).evaluate(el => el.getBoundingClientRect().top)
  expect(descriptionTop).toBeGreaterThanOrEqual(headerBottom)
})

// #136 연결 해제: 홈에서 라이브 예고(ExclusiveLives)를 뺐다. 다시 연결할 때 되살린다.
test.skip('(#136 연결 해제) 방송 조회 장애는 기획전 배너와 상품 칸을 막지 않는다', { tag: '@live' }, async ({ page }) => {
  await setup(page, { liveFailure: true })
  await page.goto('/')
  await expect(productLinks(ranking(page))).toHaveCount(2)
  await expect(page.getByRole('region', { name: '진행 중인 방송' })).not.toBeVisible()
  await expect(page.getByRole('region', { name: /^기획전:/ }).first()).toBeVisible()
  await expect(exclusive(page).getByRole('button', { name: '방송 다시 조회', exact: true })).toBeVisible()
})

test.skip('(#136 연결 해제) 라이브 예고는 일주일 날짜 칸과 일주일치 예정 방송을, 많이 본 상품은 순위를 보여준다', { tag: '@live' }, async ({ page }) => {
  await page.clock.setFixedTime(FIXTURE_NOW)
  const api = await setup(page)
  await page.goto('/')
  const lives = exclusive(page)
  const days = lives.getByRole('group', { name: '방송 날짜' })
  await expect(days.getByRole('button')).toHaveCount(7)
  await expect(days.getByRole('button', { name: '오늘 17일 방송 없음' })).toBeDisabled()
  const tomorrow = days.getByRole('button', { name: '내일 18일 방송 1개' })
  await expect(tomorrow).toHaveAttribute('aria-pressed', 'true')
  const list = lives.getByRole('list', { name: '이번 주 예정 방송' })
  // 날짜를 누르면 그날 첫 방송이 날짜 칸 바로 아래로 올라온다
  await tomorrow.click()
  await expect.poll(async () => {
    const [bar, item] = await Promise.all([days.boundingBox(), list.getByRole('listitem').first().boundingBox()])
    return bar && item ? Math.round(item.y - (bar.y + bar.height)) : null
  }).toBe(16)
  await expect(list.getByRole('link', { name: /10\. 18\(일\) 오후 8:00.*다음 라이브/ })).toHaveAttribute('href', '/lives/12')
  await expect(list.getByRole('link', { name: /오늘의 라이브/ })).toHaveCount(0)
  // 대표 상품 129,000원에 5,000원 쿠폰
  const product = list.getByRole('link', { name: /무선 헤드폰/ })
  await expect(product).toHaveAttribute('href', '/products/1')
  await expect(product).toContainText('4%124,000원')
  await expect(list.getByRole('button', { name: '알림받기' })).toBeDisabled()
  expect(api.liveRequests.some(url => url.searchParams.get('status') === 'PREPARING' && url.searchParams.get('size') === '50')).toBe(true)
  const top = ranking(page)
  await expect(top.getByLabel('1위', { exact: true })).toBeVisible()
  await expect(top.getByRole('link', { name: '더보기' })).toHaveAttribute('href', '/ranking')
  expect(api.productRequests.some(url => url.searchParams.get('sort') === 'RANKING')).toBe(true)
  await expect(page.getByRole('region', { name: '방송별 소개 상품', exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: '추천 라이브', exact: true })).toHaveCount(0)
})

test.skip('(#136 연결 해제) 진행 중인 방송이 없어도 예정 방송의 배너·추천·연결 상품을 보여준다', { tag: '@live' }, async ({ page }) => {
  await page.clock.setFixedTime(FIXTURE_NOW)
  await setup(page, { upcomingOnly: true })
  await page.goto('/')
  const hero = page.getByRole('region', { name: '추천 예정 방송', exact: true })
  await expect(hero).toContainText('방송 예정')
  await expect(hero.getByRole('link', { name: '방송 미리보기 →' })).toHaveAttribute('href', '/lives/12')
  await expect(page.getByRole('region', { name: '진행 중인 방송', exact: true })).toHaveCount(0)
  await expect(exclusive(page).getByRole('link', { name: /다음 라이브/ })).toBeVisible()
})

test.skip('(#136 연결 해제) 예정 방송 조회가 실패해도 진행 중 배너를 유지하고 예정 칸은 재조회한다', { tag: '@live' }, async ({ page }) => {
  await setup(page, { readyFailure: true, linkedFailure: true })
  await page.goto('/')
  await expect(page.getByRole('region', { name: '진행 중인 방송' })).toBeVisible()
  await expect(exclusive(page).getByText('예정된 방송을 불러오지 못했어요.', { exact: true })).toBeVisible()
  await expect(exclusive(page).getByRole('button', { name: '방송 다시 조회', exact: true })).toBeVisible()
  await expect(productLinks(ranking(page))).toHaveCount(2)
})

test.skip('(#136 연결 해제) 한 방송 목록이 실패하고 다른 목록이 비어도 방송이 없다고 단정하지 않는다', { tag: '@live' }, async ({ page }) => {
  await setup(page, { emptyLives: true, readyFailure: true })
  await page.goto('/')
  await expect(exclusive(page).getByRole('button', { name: '방송 다시 조회', exact: true })).toBeVisible()
  await expect(exclusive(page).getByText('이번 주에 예정된 방송이 아직 없어요.', { exact: true })).toHaveCount(0)
  await expect(productLinks(ranking(page))).toHaveCount(2)
})
