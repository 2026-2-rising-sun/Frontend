import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'

Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
const envelope = (data: unknown) => new Response(JSON.stringify({ success: true, data, error: null }))

test('상품 검색·상태·가격 정렬과 다음 커서를 서버에 함께 전달한다', async () => {
  const urls: URL[] = []
  globalThis.fetch = async url => { urls.push(new URL(String(url))); return envelope({ items: [], nextCursor: 'next', hasNext: true }) }
  const api = createHttpApi('/api')
  await api.products.list({ query: '100% 니트', status: 'SELLING', sort: 'PRICE_ASC', cursor: 'previous', size: 12 })
  assert.equal(urls[0].searchParams.get('q'), '100% 니트')
  assert.equal(urls[0].searchParams.get('status'), 'ON_SALE')
  assert.equal(urls[0].searchParams.get('sort'), 'PRICE_ASC')
  assert.equal(urls[0].searchParams.get('cursor'), 'previous')
  await api.products.list({ status: 'ALL', sort: 'LATEST' })
  assert.equal(urls[1].searchParams.has('status'), false)
})

test('브랜드·세일·배송 필터는 쿼리로 전달하고 꺼져 있으면 보내지 않는다', async () => {
  const urls: URL[] = []
  globalThis.fetch = async url => { urls.push(new URL(String(url))); return envelope({ items: [], nextCursor: null, hasNext: false }) }
  const api = createHttpApi('/api')
  await api.products.list({ brand: '드넬', onSale: true, deliveryType: 'TODAY' })
  assert.deepEqual([urls[0].searchParams.get('brand'), urls[0].searchParams.get('onSale'), urls[0].searchParams.get('deliveryType')], ['드넬', 'true', 'TODAY'])
  await api.products.list({ onSale: false })
  for (const key of ['brand', 'onSale', 'deliveryType']) assert.equal(urls[1].searchParams.has(key), false)
})

test('공개 방송의 예정 상태를 서버 전체 페이지 필터로 전달한다', async () => {
  let requested: URL | undefined
  globalThis.fetch = async url => { requested = new URL(String(url)); return envelope({ content: [], number: 2, size: 6, totalElements: 0, totalPages: 0 }) }
  await createHttpApi('/api').lives.list({ status: 'READY', page: 2, size: 6 })
  assert.equal(requested?.searchParams.get('status'), 'PREPARING')
  assert.equal(requested?.searchParams.get('page'), '2')
})
