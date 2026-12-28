import { test, expect, type Page } from '@playwright/test'

const envelope = (data: unknown) => ({ success: true, data, error: null })
const product = { productId: 7, name: '수분 크림', mainImageUrl: null, price: 12000, salesStatus: 'ON_SALE', available: 5, purchasable: true, version: 1, skus: [{ skuId: 701, options: [], price: 12000 }] }

/** 화면을 숨긴 것처럼 만들어 남은 기록을 바로 보내게 한다. */
const hide = (page: Page) => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
})

test('화면 진입, 상품 상세, 바로 구매가 기록 요청으로 나간다', async ({ page }) => {
  const events: Record<string, unknown>[] = []
  await page.route(/\/api\/(member|commercecore|catalog|live|notification|analytics)\//, async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/analytics/v1/behavior-events')) {
      events.push(...route.request().postDataJSON().events)
      return route.fulfill({ status: 202, json: { accepted: 0, rejected: 0 } })
    }
    if (url.pathname.endsWith('/catalog/v1/products/7')) return route.fulfill({ json: envelope(product) })
    return route.fulfill({ status: 401 })
  })

  await page.goto('/products/7')
  await expect(page.getByRole('heading', { name: '수분 크림' })).toBeVisible()
  await page.getByRole('link', { name: '바로 구매' }).click()
  await expect(page).toHaveURL(/\/login/)
  // 로그인 화면 진입 기록은 주소가 바뀐 바로 뒤에 남는다. 그 기록까지 나가도록 숨김을 되풀이한다.
  await expect.poll(async () => { await hide(page); return events.filter(e => e.eventType === 'PAGE_VIEW').length }).toBe(3)

  await expect.poll(() => events.map(e => e.eventType)).toEqual(expect.arrayContaining(['PAGE_VIEW', 'PRODUCT_DETAIL_VIEW', 'PURCHASE_CLICK']))
  const detail = events.find(e => e.eventType === 'PRODUCT_DETAIL_VIEW')
  expect(detail).toMatchObject({ screen: 'PRODUCT_DETAIL', productId: 7, entry: 'DIRECT' })
  expect(events.filter(e => e.eventType === 'PRODUCT_DETAIL_VIEW')).toHaveLength(1)
  expect(events.find(e => e.eventType === 'PURCHASE_CLICK')).toMatchObject({ productId: 7, action: 'BUY_NOW', quantity: 1 })
  expect(events.filter(e => e.eventType === 'PAGE_VIEW').map(e => e.screen)).toEqual(['PRODUCT_DETAIL', 'CHECKOUT', 'OTHER'])
  // 비회원은 주문서에 잠깐 들어갔다가 로그인으로 넘어간다. 직전 화면이 이어지는지 본다.
  expect(events.filter(e => e.eventType === 'PAGE_VIEW').map(e => e.referrerScreen)).toEqual([undefined, 'PRODUCT_DETAIL', 'CHECKOUT'])
  expect(new Set(events.map(e => e.visitorId)).size).toBe(1)
  expect(JSON.stringify(events)).not.toContain('localhost')
})

// 홈 배너: 브랜드 띠 배너 둘, 메인 배너 둘, 기획전 카드 넷(한 쪽에 2장)
const banner = (bannerId: string, slot: string, displayOrder: number, extra = {}) => ({ bannerId, slot, displayOrder, eyebrow: null, headline: [bannerId], description: null, tags: [], art: [], imageUrl: null, linkUrl: '/sale', ctaLabel: null, tone: 'sand', ...extra })
const BANNERS = [banner('brand-up', 'HOME_BRAND_TOP', 1), banner('brand-low', 'HOME_BRAND_BOTTOM', 1),
  banner('hero-first', 'HOME_HERO', 1, { ctaLabel: '세일 보기' }), banner('hero-second', 'HOME_HERO', 2, { ctaLabel: '랭킹 보기' })]
const exhibitions = [1, 2, 3, 4].map(id => ({ id, title: `기획전 ${id}`, headline: [`기획전 ${id}`], description: '설명', art: ['🎁'], tone: 'mint', startsAt: '2026-11-01T00:00:00Z', endsAt: '2030-11-30T14:59:00Z', previewProducts: [] }))
const bannerEvents = (events: Record<string, unknown>[], type: string) =>
  events.filter(e => e.eventType === type).map(({ screen, bannerId, slot, position }) => ({ screen, bannerId, slot, position }))

/** 홈 응답. lives 면 방송 슬라이드 하나를 주고, bannersAfter 동안 배너 응답을 늦춘다. 받은 기록을 모은다. */
async function homeFixture(page: Page, { lives = false, bannersAfter = 0 } = {}) {
  const events: Record<string, unknown>[] = []
  await page.route(/\/api\/(member|commercecore|catalog|live|notification|analytics)\//, async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/analytics/v1/behavior-events')) {
      events.push(...route.request().postDataJSON().events)
      return route.fulfill({ status: 202, json: { accepted: 0, rejected: 0 } })
    }
    if (url.pathname.endsWith('/catalog/v1/banners')) {
      await new Promise(resolve => setTimeout(resolve, bannersAfter))
      return route.fulfill({ json: envelope(BANNERS) })
    }
    if (url.pathname.endsWith('/catalog/v1/exhibitions')) return route.fulfill({ json: envelope(exhibitions) })
    if (url.pathname.endsWith('/catalog/v1/products')) return route.fulfill({ json: envelope({ items: [], hasNext: false, nextCursor: null }) })
    if (lives && url.pathname.endsWith('/live/v1/broadcasts')) {
      const content = url.searchParams.get('status') === 'LIVE' ? [{ id: 11, title: '오늘의 라이브', status: 'LIVE', scheduledAt: '2026-12-10T19:00:00+09:00', playbackUrl: null }] : []
      return route.fulfill({ json: { content, number: 0, size: 3, totalElements: content.length, totalPages: content.length ? 1 : 0 } })
    }
    if (lives && url.pathname.endsWith('/broadcasts/11/products')) return route.fulfill({ json: [] })
    return route.fulfill({ status: 401 })
  })
  return events
}

test('홈 메인 배너는 절반 넘게 1초 보이면 방문마다 한 번 노출을, 누르면 클릭을 기록한다', async ({ page }) => {
  const events = await homeFixture(page)
  await page.emulateMedia({ reducedMotion: 'reduce' }) // 메인 배너 자동 넘김을 멈춰 둘째 슬라이드가 보이지 않게 한다

  await page.goto('/')
  const hero = page.locator('[data-banner-id="hero-first"]')
  await expect(hero).toBeInViewport({ ratio: 0.5 })
  await page.waitForTimeout(1500)
  await hero.getByRole('link').click()
  await expect(page).toHaveURL(/\/sale$/)
  await hide(page)

  await expect.poll(() => bannerEvents(events, 'BANNER_CLICK')).toEqual([{ screen: 'HOME', bannerId: 'hero-first', slot: 'HOME_HERO', position: 1 }])
  const impressions = bannerEvents(events, 'BANNER_IMPRESSION')
  expect(impressions.filter(e => e.bannerId === 'hero-first')).toEqual([{ screen: 'HOME', bannerId: 'hero-first', slot: 'HOME_HERO', position: 1 }])
  expect(impressions.map(e => e.bannerId)).not.toContain('hero-second') // 보이지 않는 둘째 슬라이드는 노출이 아니다
})

// #136 연결 해제: 홈에서 기획전 카드와 브랜드 띠 배너를 뺐다. 다시 연결할 때 되살린다.
test.skip('홈 배너는 절반 넘게 1초 보이면 방문마다 한 번 노출을, 누르면 클릭을 기록한다', async ({ page }) => {
  const events = await homeFixture(page)
  await page.setViewportSize({ width: 1280, height: 500 }) // 띠 배너가 화면 밖으로 나갈 수 있게 낮춘다
  await page.emulateMedia({ reducedMotion: 'reduce' }) // 메인 배너 자동 넘김을 멈춰 둘째 슬라이드가 보이지 않게 한다

  await page.goto('/')
  const brandUp = page.locator('[data-banner-id="brand-up"]')
  const cards = page.locator('[data-banner-slot="HOME_EXHIBITION"]')
  await expect(cards).toHaveCount(2)
  await expect(page.locator('[data-banner-id="hero-first"]')).toBeInViewport({ ratio: 0.5 })
  await page.waitForTimeout(1500)
  await brandUp.scrollIntoViewIfNeeded()
  await expect(brandUp).toBeInViewport({ ratio: 0.5 })
  await page.waitForTimeout(1500)
  // 벗어났다가 같은 방문 안에서 다시 보여도 노출은 한 번이다.
  await page.locator('[data-banner-id="brand-low"]').scrollIntoViewIfNeeded()
  await expect(brandUp).not.toBeInViewport()
  await page.waitForTimeout(1500)
  await brandUp.scrollIntoViewIfNeeded()
  await page.waitForTimeout(1500)
  await brandUp.getByRole('link').click()
  await expect(page).toHaveURL(/\/sale$/)
  await hide(page)

  await expect.poll(() => bannerEvents(events, 'BANNER_CLICK')).toEqual([{ screen: 'HOME', bannerId: 'brand-up', slot: 'HOME_BRAND_TOP', position: 1 }])
  const impressions = bannerEvents(events, 'BANNER_IMPRESSION')
  expect(impressions.filter(e => e.bannerId === 'brand-up')).toEqual([{ screen: 'HOME', bannerId: 'brand-up', slot: 'HOME_BRAND_TOP', position: 1 }])
  expect(impressions).toContainEqual({ screen: 'HOME', bannerId: 'hero-first', slot: 'HOME_HERO', position: 1 })
  expect(impressions).toContainEqual({ screen: 'HOME', bannerId: 'brand-low', slot: 'HOME_BRAND_BOTTOM', position: 1 })
  // 보이지 않는 둘째 슬라이드와 넘기지 않은 쪽의 기획전 카드(3, 4)는 노출이 아니다.
  expect(impressions.map(e => e.bannerId)).not.toContain('hero-second')
  expect(impressions.filter(e => e.slot === 'HOME_EXHIBITION').map(e => e.position).every(position => Number(position) <= 2)).toBe(true)
  expect(new Set(impressions.map(e => `${e.slot}:${e.bannerId}`)).size).toBe(impressions.length)
})

test('방송 슬라이드 뒤에 배너가 늦게 붙어도, 넘겨서 보인 메인 배너만 노출로 센다', async ({ page }) => {
  const events = await homeFixture(page, { lives: true, bannersAfter: 1500 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const hero = page.getByRole('region', { name: '메인 배너' })
  await expect(hero.getByRole('region', { name: '진행 중인 방송' })).toBeVisible()
  await expect(hero.locator('[aria-roledescription="slide"]')).toHaveCount(3) // 방송 1장 뒤에 배너 2장이 붙는다
  await page.waitForTimeout(1200) // 방송 슬라이드는 배너가 아니라 기록하지 않는다
  await hero.getByRole('button', { name: '다음 배너' }).click()
  await page.waitForTimeout(1500)
  await hide(page)

  await expect.poll(() => bannerEvents(events, 'BANNER_IMPRESSION').filter(e => e.slot === 'HOME_HERO'))
    .toEqual([{ screen: 'HOME', bannerId: 'hero-first', slot: 'HOME_HERO', position: 1 }])
})
