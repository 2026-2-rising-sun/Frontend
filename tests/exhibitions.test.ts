import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import { exhibitionState } from '../src/domain/exhibitions'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
const envelope = (data: unknown) => new Response(JSON.stringify({ success: true, data, error: null }))

test('기획전은 시작 전, 진행 중, 종료로 나뉜다', () => {
  const exhibition = { startsAt: '2026-11-01T00:00:00Z', endsAt: '2026-11-30T14:59:00Z' }
  assert.equal(exhibitionState(exhibition as never, Date.parse('2026-10-31T23:59:59Z')), 'UPCOMING')
  assert.equal(exhibitionState(exhibition as never, Date.parse('2026-11-16T00:00:00Z')), 'ACTIVE')
  assert.equal(exhibitionState(exhibition as never, Date.parse('2026-11-30T14:59:00Z')), 'ENDED')
})

test('기획전은 카탈로그에서 받고, 모르는 배너 색은 기본색으로, 묶음 상품은 상품 모양으로 바꾼다', async () => {
  const urls: URL[] = []
  globalThis.fetch = async url => {
    urls.push(new URL(String(url)))
    const summary = { id: 7, title: '겨울 보습 기획전', headline: ['겨울', '보습'], description: '설명', art: ['🧴'], tone: 'neon', category: 'skincare', startsAt: '2026-11-01T00:00:00Z', endsAt: '2026-11-30T14:59:00Z' }
    return envelope(urls.length === 1 ? [summary] : { ...summary, sections: [{ title: '스킨케어', products: [{ productId: 3, name: '수분 크림', mainImageUrl: null, price: 10000, salesStatus: 'ON_SALE' }] }] })
  }
  const api = createHttpApi('/api')
  const [summary] = await api.exhibitions.list()
  assert.equal(summary.id, '7'); assert.equal(summary.tone, 'lavender'); assert.equal(summary.category, 'skincare'); assert.deepEqual(summary.previewProducts, []) // 대표 상품이 없으면 빈 목록
  const exhibition = await api.exhibitions.get('7')
  assert.equal(exhibition.sections[0].products[0].id, '3'); assert.equal(exhibition.sections[0].products[0].status, 'SELLING')
  assert.deepEqual(urls.map(url => url.pathname), ['/api/catalog/v1/exhibitions', '/api/catalog/v1/exhibitions/7'])
})
