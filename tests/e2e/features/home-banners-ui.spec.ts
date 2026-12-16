import { expect, test, type Page } from '@playwright/test'

// 홈 배너는 카탈로그 GET /catalog/v1/banners 로 그린다. 메인 배너(HOME_HERO)는 방송 슬라이드 뒤에, 브랜드 띠 배너는 자리(HOME_BRAND_TOP, HOME_BRAND_BOTTOM)대로 들어간다.
const banner = (bannerId: string, slot: string, displayOrder: number, extra = {}) => ({
  bannerId,
  slot,
  displayOrder,
  eyebrow: null,
  headline: [bannerId],
  description: null,
  tags: [],
  art: [],
  imageUrl: null,
  linkUrl: '/sale',
  ctaLabel: null,
  tone: 'berry',
  ...extra,
})
const BANNERS = [
  banner('brand-low', 'HOME_BRAND_BOTTOM', 1, {
    eyebrow: '아래 자리 문구,',
    headline: ['아랫브랜드'],
    tags: ['하단'],
    linkUrl: '/?q=%EC%95%84%EB%9E%AB',
    tone: 'fog',
  }),
  banner('brand-up', 'HOME_BRAND_TOP', 1, {
    eyebrow: '위 자리 문구,',
    headline: ['윗브랜드'],
    tags: ['상단', '태그'],
    art: ['🎁'],
    tone: 'unknown',
  }),
  // 서버 순서와 관계없이 displayOrder 순서로 보인다.
  banner('hero-second', 'HOME_HERO', 2, {
    eyebrow: '둘째',
    headline: ['두 번째', '배너'],
    ctaLabel: '랭킹 보기',
    linkUrl: '/ranking',
  }),
  banner('hero-first', 'HOME_HERO', 1, {
    eyebrow: '첫째',
    headline: ['API에서 온', '첫 배너'],
    description: '배너 설명',
    ctaLabel: '세일 보기',
    tone: 'plum',
  }),
  banner('unknown-slot', 'HOME_POPUP', 1),
]

async function fixture(page: Page, options: { bannerFailure?: boolean } = {}) {
  await page.route(/\/api\/(member|catalog|commercecore|live|notification)\//, (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/catalog/v1/banners'))
      return options.bannerFailure
        ? route.fulfill({ status: 503, json: { message: '배너 조회 실패' } })
        : route.fulfill({ json: { success: true, data: BANNERS, error: null } })
    if (url.pathname.endsWith('/live/v1/broadcasts')) {
      const content =
        url.searchParams.get('status') === 'LIVE'
          ? [
              {
                id: 11,
                title: '오늘의 라이브',
                status: 'LIVE',
                scheduledAt: '2026-12-10T19:00:00+09:00',
                playbackUrl: null,
              },
            ]
          : []
      return route.fulfill({
        json: {
          content,
          number: 0,
          size: 3,
          totalElements: content.length,
          totalPages: content.length ? 1 : 0,
        },
      })
    }
    if (url.pathname.endsWith('/broadcasts/11/products')) return route.fulfill({ json: [] })
    if (url.pathname.endsWith('/catalog/v1/products'))
      return route.fulfill({ json: { items: [], hasNext: false, nextCursor: null } })
    return route.fulfill({ status: 404 })
  })
}

test(
  '메인 배너와 브랜드 띠 배너를 API 응답대로 자리, 순서에 맞춰 그리고 배너 ID와 자리를 싣는다',
  { tag: '@live' },
  async ({ page }) => {
    await fixture(page)
    await page.goto('/')
    const hero = page.getByRole('region', { name: '메인 배너' })
    await expect(hero.locator('[aria-roledescription="slide"]')).toHaveCount(3) // 방송 1장 + 배너 2장, 모르는 자리는 뺀다
    const promos = hero.locator('[data-banner-slot="HOME_HERO"]')
    await expect(promos).toHaveCount(2)
    await expect(promos.nth(0)).toHaveAttribute('data-banner-id', 'hero-first')
    await expect(promos.nth(0)).toHaveAttribute('data-banner-position', '1')
    await expect(promos.nth(1)).toHaveAttribute('data-banner-id', 'hero-second')
    await expect(promos.nth(1)).toHaveAttribute('data-banner-position', '2')

    await hero.getByRole('button', { name: '다음 배너' }).click()
    const first = page.getByRole('region', { name: '기획전: API에서 온 첫 배너' })
    await expect(first).toContainText('첫째')
    await expect(first).toContainText('배너 설명')
    await expect(first.getByRole('link', { name: '세일 보기 →' })).toHaveAttribute('href', '/sale')

    const brands = page.getByRole('complementary', { name: '브랜드 광고' })
    await expect(brands).toHaveCount(2)
    await expect(brands.nth(0)).toHaveAttribute('data-banner-id', 'brand-up')
    await expect(brands.nth(0)).toHaveAttribute('data-banner-slot', 'HOME_BRAND_TOP')
    await expect(brands.nth(0)).toContainText('위 자리 문구, 윗브랜드')
    await expect(brands.nth(0)).toContainText('#상단#태그')
    await expect(brands.nth(1)).toHaveAttribute('data-banner-id', 'brand-low')
    await expect(brands.nth(1)).toHaveAttribute('data-banner-slot', 'HOME_BRAND_BOTTOM')
    await brands.nth(1).getByRole('link').click()
    await expect(page).toHaveURL(/\/\?q=%EC%95%84%EB%9E%AB$/)
  },
)

test(
  '배너 조회가 실패하면 배너 자리만 비우고 방송 슬라이드와 나머지 홈은 그대로 보인다',
  { tag: '@live' },
  async ({ page }) => {
    await fixture(page, { bannerFailure: true })
    await page.goto('/')
    await expect(page.getByRole('region', { name: '진행 중인 방송' })).toBeVisible()
    await expect(
      page.getByRole('region', { name: '메인 배너' }).locator('[aria-roledescription="slide"]'),
    ).toHaveCount(1)
    await expect(page.locator('[data-banner-id]')).toHaveCount(0)
    await expect(page.getByRole('complementary', { name: '브랜드 광고' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: '요즘 주목 받는 상품' })).toBeVisible()
    await expect(page.getByRole('region', { name: '조회 급상승, 인기템' })).toBeVisible()
  },
)
