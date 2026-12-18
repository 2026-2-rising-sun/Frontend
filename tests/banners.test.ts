import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import { banners, type BannerDto } from '../src/api/http/banners'
import { homeBanners } from '../scripts/mockBanners'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })

const dto = (bannerId: string, slot: string, displayOrder: number, extra: Partial<BannerDto> = {}): BannerDto => ({ bannerId, slot, displayOrder, headline: [bannerId], linkUrl: '/sale', tone: 'berry', ...extra })

test('배너는 자리(메인, 상단, 하단), displayOrder, bannerId 순으로 다시 정렬한다', () => {
  const items = banners([
    dto('c', 'HOME_BRAND_BOTTOM', 1), dto('b', 'HOME_HERO', 2), dto('z', 'HOME_HERO', 1), dto('a', 'HOME_HERO', 1), dto('t', 'HOME_BRAND_TOP', 0),
  ])
  assert.deepEqual(items.map(item => `${item.slot}:${item.bannerId}`), ['HOME_HERO:a', 'HOME_HERO:z', 'HOME_HERO:b', 'HOME_BRAND_TOP:t', 'HOME_BRAND_BOTTOM:c'])
})

test('모르는 자리와 제목이 없는 배너는 빼고, 빠진 선택 값은 null 이나 빈 목록으로 채운다', () => {
  const [item, ...rest] = banners([dto('x', 'HOME_POPUP', 1), dto('y', 'HOME_HERO', 1, { headline: [] }), dto('ok', 'HOME_BRAND_TOP', 1, { tags: null, art: undefined })])
  assert.equal(rest.length, 0)
  assert.deepEqual(item, { bannerId: 'ok', slot: 'HOME_BRAND_TOP', displayOrder: 1, eyebrow: null, headline: ['ok'], description: null, tags: [], art: [], imageUrl: null, linkUrl: '/sale', ctaLabel: null, tone: 'berry' })
})

test('홈 배너는 로그인 없이 카탈로그에서 받는다', async () => {
  const calls: { url: URL; options?: RequestInit }[] = []
  globalThis.fetch = async (url, options) => {
    calls.push({ url: new URL(String(url)), options })
    return new Response(JSON.stringify({ success: true, data: homeBanners(Date.parse('2026-12-07T00:00:00+09:00')), error: null }))
  }
  const items = await createHttpApi('/api').banners.current()
  assert.equal(calls[0].url.pathname, '/api/catalog/v1/banners')
  assert.equal(new Headers(calls[0].options?.headers).has('Authorization'), false)
  assert.deepEqual(items.map(item => `${item.slot}:${item.bannerId}`), ['HOME_HERO:promo-today', 'HOME_HERO:promo-sale', 'HOME_HERO:promo-ranking', 'HOME_BRAND_TOP:sugyeol', 'HOME_BRAND_BOTTOM:cozyhome'])
  const sugyeol = items[3]
  assert.deepEqual([items[4].headline, items[4].linkUrl], [['모노하우스'], `/categories/living?brand=${encodeURIComponent('모노하우스')}`])
  assert.equal(sugyeol.eyebrow, '단계별 피부 보습,'); assert.deepEqual(sugyeol.headline, ['소담결']); assert.equal(sugyeol.linkUrl, `/categories/beauty?brand=${encodeURIComponent('소담결')}`)
})

test('로컬 모의 배너의 브랜드 광고는 매주 월요일 0시(한국 시간)에 상단, 하단을 맞바꾼다', () => {
  const top = (now: string) => homeBanners(Date.parse(now)).find(item => item.slot === 'HOME_BRAND_TOP')?.bannerId
  assert.equal(top('2026-12-07T00:00:00+09:00'), 'sugyeol')
  assert.equal(top('2026-12-13T23:59:59+09:00'), 'sugyeol')
  assert.equal(top('2026-12-14T00:00:00+09:00'), 'cozyhome')
  assert.equal(top('2026-12-21T00:00:00+09:00'), 'sugyeol')
  assert.equal(top('2026-12-06T23:59:59+09:00'), 'cozyhome') // 기준 전 주도 같은 규칙
})

test('앱 밖으로 가는 링크(javascript:, 외부 주소)의 배너는 뺀다', () => {
  const items = banners(['javascript:alert(1)', 'https://evil.example', '//evil.example', '/\\evil.example', 'sale', '/sale'].map((linkUrl, i) => dto(`b${i}`, 'HOME_HERO', i, { linkUrl })))
  assert.deepEqual(items.map(item => item.linkUrl), ['/sale'])
})

test('배너 대표 상품은 링크 주제의 기존 조회에서 고르고, 앞 배너가 쓴 상품은 건너뛴다', async () => {
  const { loadBannerProducts } = await import('../src/features/home/bannerProduct')
  const calls: any[] = []
  const item = (id: string) => ({ id, price: 1000 })
  const api = {
    products: { list: async (params: any) => { calls.push(params); return { items: params.sort === 'RANKING' ? [item('a'), item('b')] : [item('a'), item('c')], nextCursor: null, hasNext: false } } },
    coupons: { product: async (id: string) => id === 'a' ? [{ soldOut: false, startsAt: '2000-01-01T00:00:00Z', endsAt: '2999-01-01T00:00:00Z', expiresAt: '2999-01-01T00:00:00Z', fixedDiscount: 500 }] : [] },
  } as never
  const links = ['/today', '/sale', '/ranking', '/categories/beauty?brand=%EC%86%8C%EB%8B%B4%EA%B2%B0']
  const result = await loadBannerProducts(api, links.map(linkUrl => ({ linkUrl })))
  // today=a(신상품), sale=쿠폰 상품은 a 뿐이라 겹쳐 null, ranking=a 건너뛰고 b, 브랜드=c
  assert.deepEqual(result.map(p => p?.id ?? null), ['a', null, 'b', 'c'])
  assert.deepEqual(calls.filter(c => 'cursor' in c), [{ status: 'SELLING', sort: 'LATEST', size: 20, cursor: null }]) // /sale 은 20개씩, 이 모의 응답엔 다음 페이지가 없어 한 번
  assert.deepEqual(calls.find(c => c.brand), { status: 'SELLING', size: 5, sort: 'LATEST', category: 'BEAUTY', brand: '소담결' })
})
