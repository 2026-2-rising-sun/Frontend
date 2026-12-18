import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createSellerProducts } from '../src/api/http/sellerProducts'
import type { HttpClient } from '../src/api/http/client'

const PRODUCTS = '/catalog/v1/seller/products'
const black = { skuId: 81, options: [{ type: 'COLOR', value: '검정' }], price: 1200, available: 7 }
const white = { skuId: 82, options: [{ type: 'COLOR', value: '흰색' }], price: 1400, available: 0 }
const dto = (productId = 42, status = 'ON_SALE') => ({ productId, version: 3, name: '상품', description: '설명', category: null, mainImageUrl: '/image', status, skus: [black, white] })
const image = new File(['image'], 'image.png', { type: 'image/png' })

type Call = { path: string; options: Parameters<HttpClient>[1] }
function setup(answer: (call: Call) => unknown = () => undefined, sellerName?: string) {
  const calls: Call[] = []
  const products = createSellerProducts((async (path, options) => { const call = { path, options }; calls.push(call); return answer(call) }) as HttpClient, () => sellerName)
  return { calls, products }
}
const jsonPart = async (call: Call) => JSON.parse(await ((call.options!.body as FormData).get('request') as Blob).text())

test('상품 등록은 JSON·사진을 한 번에 보내고, 판매 준비 중(READY)이어도 성공으로 처리한다', async () => {
  const { calls, products } = setup(() => dto(42, 'READY'))
  const result = await products.create({ name: ' 상품 ', description: ' 설명 ', category: 'FOOD', image, idempotencyKey: 'create-key',
    skus: [{ options: [{ type: 'COLOR', value: ' 검정 ' }], price: 1200, initialStock: 7 }, { options: [{ type: 'COLOR', value: '흰색' }], price: 1400, initialStock: 0 }] })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].path, `${PRODUCTS}/registrations`)
  assert.equal(calls[0].options?.method, 'POST')
  assert.deepEqual(calls[0].options?.headers, { 'X-Idempotency-Key': 'create-key' })
  const body = calls[0].options?.body as FormData
  assert.equal((body.get('file') as File).name, 'image.png')
  assert.equal((body.get('request') as Blob).type, 'application/json')
  assert.deepEqual(await jsonPart(calls[0]), { name: '상품', description: '설명', category: 'FOOD', skus: [
    { options: [{ type: 'COLOR', value: '검정' }], price: 1200, initialStock: 7 }, { options: [{ type: 'COLOR', value: '흰색' }], price: 1400, initialStock: 0 },
  ] })
  assert.equal(result.productId, '42')
  assert.equal(result.status, 'READY')
  assert.deepEqual(result.skus.map(sku => sku.skuId), ['81', '82'])
})

test('상품 등록·수정 요청에 로그인한 판매자 이름을 brandName 으로 채운다', async () => {
  const { calls, products } = setup(() => dto(), '드넬')
  await products.create({ name: '상품', description: '설명', category: 'FOOD', image, idempotencyKey: 'k', skus: [{ options: [], price: 1200, initialStock: 1 }] })
  await products.updateBasicInfo('42', { name: '상품', description: '설명', version: 3 })
  assert.equal((await jsonPart(calls[0])).brandName, '드넬')
  assert.equal((await jsonPart(calls[1])).brandName, '드넬')
})

test('본인 상품 목록의 상태·SKU ID를 바꾸고 전체 수로 다음 페이지를 판단한다', async () => {
  const { calls, products } = setup(() => ({ items: [dto(1, 'READY'), dto(2, 'SOLD_OUT')], page: 0, size: 2, totalElements: 3 }))
  const result = await products.list({ page: 0, size: 2 })
  assert.deepEqual(calls[0], { path: PRODUCTS, options: { query: { page: 0, size: 2 } } })
  assert.deepEqual(result.items.map(item => [item.id, item.status]), [['1', 'READY'], ['2', 'SOLD_OUT']])
  assert.equal(result.items[0].skus[0].skuId, '81')
  assert.equal(result.hasNext, true)
  const last = setup(() => ({ items: [dto(3)], page: 1, size: 2, totalElements: 3 }))
  assert.equal((await last.products.list({ page: 1, size: 2 })).hasNext, false)
})

test('상품 한 건은 본인 상품 목록에서 찾고, 끝까지 없으면 NOT_FOUND다', async () => {
  const { calls, products } = setup(({ options }) => ({ items: options?.query?.page === 0 ? [dto(1)] : [dto(42)], page: options?.query?.page, size: 100, totalElements: 101 }))
  assert.equal((await products.get('42')).id, '42')
  assert.deepEqual(calls.map(call => call.options?.query?.page), [0, 1])
  await assert.rejects(products.get('99'), { code: 'NOT_FOUND' })
})

test('기본정보 수정은 읽은 버전과 함께 보내고, 새 사진이 있을 때만 파일을 넣는다', async () => {
  const { calls, products } = setup()
  await products.updateBasicInfo('42', { name: '새 이름', description: '새 설명', version: 3 })
  assert.equal(calls[0].path, `${PRODUCTS}/42`)
  assert.equal(calls[0].options?.method, 'PATCH')
  assert.deepEqual(await jsonPart(calls[0]), { version: 3, name: '새 이름', description: '새 설명' })
  assert.equal((calls[0].options!.body as FormData).has('file'), false)
  await products.updateBasicInfo('42', { name: '새 이름', description: '새 설명', category: 'BEAUTY', version: 3, image })
  assert.equal((await jsonPart(calls[1])).category, 'BEAUTY')
  assert.equal(((calls[1].options!.body as FormData).get('file') as File).name, 'image.png')
})

test('가격·재고는 SKU마다 바꾸고 삭제에는 버전을 보낸다', async () => {
  const { calls, products } = setup()
  await products.changePrice('42', '81', 1500)
  await products.adjustStock('42', '81', -2)
  await products.remove('42', 3)
  assert.deepEqual(calls, [
    { path: `${PRODUCTS}/42/skus/81/price`, options: { method: 'PUT', body: { price: 1500 } } },
    { path: `${PRODUCTS}/42/skus/81/stock-adjustments`, options: { method: 'POST', body: { quantityDelta: -2 } } },
    { path: `${PRODUCTS}/42`, options: { method: 'DELETE', query: { version: 3 } } },
  ])
})
