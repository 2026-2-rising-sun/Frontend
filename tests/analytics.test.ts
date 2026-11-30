import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import type { Api, InteractionInput } from '../src/domain/ports'
import { changeFrom, formatDuration, formatRatio, insightQuery, nextSort, niceMax, pageWindow, sortRows } from '../src/features/analytics/metrics'
import { reportEnterOnce } from '../src/features/live/interactions'
import { shareBroadcast } from '../src/features/live/share'

Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
const envelope = (data: unknown) => new Response(JSON.stringify({ success: true, data, error: null }), { status: 200 })

test('방송통계 어댑터는 판매자 토큰으로 조회하고 ID와 썸네일 주소를 화면 형식으로 바꾼다', async () => {
  const calls: { url: URL; headers: Headers }[] = []
  const report = { broadcastId: 3, title: '가을', startedAt: '2026-11-01T11:00:00Z', endedAt: '2026-11-01T12:00:00Z', metrics: { enterCount: 5 } }
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/auth/login')) return envelope({ accessToken: 'seller-token', refreshToken: 'r' })
    if (url.pathname.endsWith('/members/me')) return envelope({ memberId: 'm', email: 's@local.test', displayName: 's', roles: ['SELLER'] })
    calls.push({ url, headers: new Headers(init?.headers) })
    if (url.pathname.endsWith('/insights')) return envelope({ from: '2026-10-30', to: '2026-11-28', filters: { broadcasts: [{ broadcastId: 3, title: '가을' }], products: [{ productId: 9, name: '니트' }] }, funnel: [], groups: [], relations: { watchTime: [], engagement: [], coupon: [] } })
    if (url.pathname.endsWith('/broadcasts/3')) return envelope({ broadcast: { broadcastId: 3, title: '가을', status: 'ENDED', startedAt: report.startedAt, endedAt: report.endedAt }, metrics: report.metrics, products: [{ productId: 9, name: '니트' }], retention: [] })
    return envelope({ latest: report, previous: null, items: [{ broadcastId: 3, title: '가을', status: 'ENDED', enterCount: 5, thumbnailId: 'abc' }, { broadcastId: 2, title: '여름', status: 'LIVE', enterCount: 0, thumbnailId: null }], page: 1, size: 10, totalElements: 12, totalPages: 2 })
  }
  const api = createHttpApi('/api', true)
  await api.auth.login('seller', 'seller')

  const overview = await api.seller.analytics.overview({ query: '가을', page: 1, size: 10 })
  assert.equal(calls[0].url.pathname, '/api/live/v1/seller/analytics/broadcasts')
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), { query: '가을', page: '1', size: '10' })
  assert.equal(calls[0].headers.get('Authorization'), 'Bearer seller-token')
  assert.equal(overview.latest?.broadcastId, '3')
  assert.equal(overview.previous, null)
  assert.deepEqual(overview.items.map(item => [item.broadcastId, item.thumbnailUrl]), [['3', '/api/live/v1/broadcast-thumbnails/abc'], ['2', null]])

  const detail = await api.seller.analytics.broadcast('3')
  assert.equal(calls[1].url.pathname, '/api/live/v1/seller/analytics/broadcasts/3')
  assert.equal(detail.broadcast.broadcastId, '3')
  assert.equal(detail.products[0].productId, '9')

  const insights = await api.seller.analytics.insights({ viewer: 'GUEST', groupBy: 'HOUR', productId: '9' })
  assert.equal(calls[2].url.pathname, '/api/live/v1/seller/analytics/insights')
  assert.deepEqual(Object.fromEntries(calls[2].url.searchParams), { viewer: 'GUEST', groupBy: 'HOUR', productId: '9' })
  assert.equal(insights.filters.broadcasts[0].broadcastId, '3')
  assert.equal(insights.filters.products[0].productId, '9')
})

test('직전 대비는 직전 방송이 없거나 0이면 비율을 지어내지 않는다', () => {
  assert.deepEqual(changeFrom(120, 100), { direction: 'up', text: '직전 대비 20% ▲' })
  assert.deepEqual(changeFrom(2, 3), { direction: 'down', text: '직전 대비 33.3% ▼' })
  assert.equal(changeFrom(100, 100).direction, 'same')
  assert.equal(changeFrom(10000, 10001).direction, 'same')
  assert.equal(changeFrom(5, undefined).direction, 'none')
  assert.equal(changeFrom(0, 0).direction, 'same')
  assert.equal(changeFrom(5, 0).direction, 'up')
  assert.doesNotMatch(changeFrom(5, 0).text, /%|Infinity/)
})

test('시간·비율·눈금·페이지 번호를 화면 값으로 만든다', () => {
  assert.equal(formatDuration(80), '1:20')
  assert.equal(formatDuration(0), '0:00')
  assert.equal(formatDuration(3725), '1:02:05')
  assert.equal(formatRatio(1, 0), '-')
  assert.equal(formatRatio(1, 8), '12.5%')
  assert.deepEqual([0, 3, 7, 130, 31000].map(niceMax), [4, 4, 10, 200, 40000])
  assert.deepEqual(pageWindow(0, 1), [0])
  assert.deepEqual(pageWindow(0, 0), [])
  assert.deepEqual(pageWindow(6, 20), [4, 5, 6, 7, 8])
  assert.deepEqual(pageWindow(19, 20), [15, 16, 17, 18, 19])
})

test('표 정렬은 숫자와 이름을 구분하고 정렬 전에는 서버 순서를 지킨다', () => {
  const rows = [{ name: '나', amount: 5 }, { name: '가', amount: 30 }, { name: '다', amount: 7 }]
  assert.deepEqual(sortRows(rows, null), rows)
  assert.deepEqual(sortRows(rows, { key: 'amount', direction: 'desc' }).map(row => row.amount), [30, 7, 5])
  assert.deepEqual(sortRows(rows, { key: 'name', direction: 'asc' }).map(row => row.name), ['가', '나', '다'])
  assert.equal(rows[0].name, '나') // 원본은 바꾸지 않는다
  assert.deepEqual(nextSort(null, 'amount'), { key: 'amount', direction: 'desc' })
  assert.deepEqual(nextSort({ key: 'amount', direction: 'desc' }, 'amount'), { key: 'amount', direction: 'asc' })
  assert.deepEqual(nextSort({ key: 'amount', direction: 'asc' }, 'name'), { key: 'name', direction: 'desc' })
})

test('인사이트 주소 조건은 알 수 없는 값을 기본값으로 바꾼다', () => {
  assert.deepEqual(insightQuery(new URLSearchParams('viewer=ADMIN&groupBy=x')), { from: undefined, to: undefined, broadcastId: undefined, productId: undefined, viewer: 'ALL', groupBy: 'BROADCAST' })
  assert.deepEqual(insightQuery(new URLSearchParams('from=2026-11-01&to=2026-11-28&broadcastId=3&viewer=MEMBER&groupBy=WEEKDAY')), { from: '2026-11-01', to: '2026-11-28', broadcastId: '3', productId: undefined, viewer: 'MEMBER', groupBy: 'WEEKDAY' })
})

test('입장은 LIVE 방송마다 한 번만 상품·프로모션 없이 보낸다', () => {
  const sent: [string, InteractionInput][] = []
  const api = { lives: { trackInteraction: async (id: string, input: InteractionInput) => { sent.push([id, input]) } } } as unknown as Api
  const reported = { current: null as string | null }
  reportEnterOnce(api, '1', undefined, reported)
  reportEnterOnce(api, '1', { id: '1', status: 'READY' }, reported)
  assert.equal(sent.length, 0)
  reportEnterOnce(api, '1', { id: '1', status: 'LIVE' }, reported)
  reportEnterOnce(api, '1', { id: '1', status: 'LIVE' }, reported) // 15초 재조회
  assert.equal(sent.length, 1)
  assert.deepEqual(Object.keys(sent[0][1]).sort(), ['type', 'viewerId'])
  assert.equal(sent[0][1].type, 'BROADCAST_ENTER')
  reportEnterOnce(api, '2', { id: '1', status: 'LIVE' }, reported) // 이전 방송의 남은 데이터
  assert.equal(sent.length, 1)
  reportEnterOnce(api, '2', { id: '2', status: 'LIVE' }, reported)
  assert.deepEqual(sent.map(([id]) => id), ['1', '2'])
})

test('공유는 Web Share를 먼저 쓰고 안 되면 링크를 복사한다', async () => {
  const data = { title: '방송', url: 'http://localhost:5173/lives/1' }
  const copied: string[] = []
  const clipboard = { writeText: async (text: string) => { copied.push(text) } }
  assert.equal(await shareBroadcast(data, { share: async () => {}, clipboard }), 'shared')
  assert.equal(await shareBroadcast(data, { share: async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }) }, clipboard }), 'cancelled')
  assert.equal(copied.length, 0)
  assert.equal(await shareBroadcast(data, { share: async () => { throw new Error('denied') }, clipboard }), 'copied')
  assert.equal(await shareBroadcast(data, { clipboard }), 'copied')
  assert.deepEqual(copied, [data.url, data.url])
  assert.equal(await shareBroadcast(data, {}), 'failed')
  assert.equal(await shareBroadcast(data, { clipboard: { writeText: async () => { throw new Error('blocked') } } }), 'failed')
})
