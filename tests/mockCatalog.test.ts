import { strict as assert } from 'node:assert'
import type { IncomingMessage } from 'node:http'
import { test } from 'node:test'
import { catalogMock, mockProducts } from '../scripts/mockCatalog'
import { exhibitionMock } from '../scripts/mockPromotions'
import { BRANDS } from '../src/features/shopping/brands'
import { levelPercent, reviewCount, satisfiedPercent } from '../src/features/shopping/satisfaction'

const GET = { method: 'GET' } as IncomingMessage
const ask = (path: string) => catalogMock()(new URL(path, 'http://127.0.0.1'), GET)

test('모든 모의 기획전 구역에 상품이 1개 이상 있다', () => {
  const ask = exhibitionMock(mockProducts())
  const list = ask(new URL('/v1/exhibitions', 'http://127.0.0.1'), GET)!.body as { id: string }[]
  assert.ok(list.length > 0)
  for (const { id } of list) {
    const { sections } = ask(new URL(`/v1/exhibitions/${id}`, 'http://127.0.0.1'), GET)!.body as { sections: { title: string; products: unknown[] }[] }
    for (const section of sections) assert.ok(section.products.length > 0, `${id} / ${section.title}`)
  }
})

test('모의 목록은 브랜드·세일·배송 필터를 적용하고 상품마다 sellerId 가 있다', () => {
  const all = mockProducts()
  assert.ok(all.every(product => product.sellerId))
  // 상품의 브랜드는 BRANDS 에 있고 그 카테고리와 같다. 10곳 모두 상품이 있다.
  for (const product of all) assert.equal(BRANDS.find(item => item.name === product.brandName)?.category, product.category, product.name)
  assert.deepEqual([...new Set(all.map(product => product.brandName))].toSorted(), BRANDS.map(item => item.name).toSorted())
  const brand = all[0].brandName
  assert.equal(new Set(all.filter(product => product.brandName === brand).map(product => product.sellerId)).size, 1)
  const items = (query: string) => (ask(`/v1/products?size=50&${query}`)!.body as { items: typeof all }).items
  assert.ok(items(`brand=${encodeURIComponent(brand)}`).every(product => product.brandName === brand))
  const sale = items('onSale=true')
  assert.ok(sale.length > 0 && sale.every(product => (product.originalPrice ?? 0) > product.price))
  const today = items('deliveryType=TODAY')
  assert.ok(today.length > 0 && today.every(product => product.deliveryType === 'TODAY'))
})

test('모의 상품은 카테고리마다 15개 이상이고, 할인 상품은 원가가 베리특가보다 비싸다', () => {
  const products = mockProducts()
  for (const category of ['FOOD', 'LIVING', 'DIGITAL', 'BEAUTY', 'FASHION', 'KIDS', 'ETC']) {
    assert.ok(products.filter(product => product.category === category).length >= 15, category)
  }
  for (const product of products) {
    if (product.originalPrice !== null) assert.ok(product.originalPrice > product.price, product.name)
    assert.equal(product.salesStatus === 'SOLD_OUT', product.available === 0)
  }
  assert.ok(products.some(product => product.freeShipping) && products.some(product => !product.freeShipping))
  // 옷은 색상과 사이즈, 프라이팬은 사이즈와 구성처럼 상품 특성에 맞는 옵션 조합마다 SKU 가 있다.
  const coat = products.find(product => product.name.startsWith('울 블렌디드'))!
  assert.equal(coat.skus.length, 16)
  assert.deepEqual(coat.skus[0].options.map(option => option.type), ['COLOR', 'SIZE'])
  const pan = products.find(product => product.name.startsWith('인덕션 통주물 프라이팬'))!
  assert.deepEqual(pan.skus[0].options.map(option => option.type), ['SIZE', 'OTHER'])
  assert.ok(pan.skus.some(sku => sku.options[1].value === '2개 세트' && sku.price > pan.price))
  const skus = products.flatMap(product => product.skus)
  assert.equal(new Set(skus.map(sku => sku.skuId)).size, skus.length)
  assert.ok(products.every(product => product.skus.length > 0) && skus.every(sku => sku.price > 0))
  assert.deepEqual(mockProducts().map(product => product.name), products.map(product => product.name))
})

test('모의 상품 목록은 카테고리, 검색, 정렬, 커서를 지킨다', () => {
  const page = ask('/v1/products?category=FOOD&sort=PRICE_ASC&size=5')?.body as { items: { category: string; price: number }[]; nextCursor: string; hasNext: boolean }
  assert.equal(page.items.length, 5)
  assert.ok(page.items.every(item => item.category === 'FOOD'))
  assert.deepEqual(page.items.map(item => item.price), page.items.map(item => item.price).toSorted((a, b) => a - b))
  assert.equal(page.hasNext, true)
  const next = ask(`/v1/products?category=FOOD&sort=PRICE_ASC&size=5&cursor=${page.nextCursor}`)?.body as { items: { price: number }[] }
  assert.ok(next.items[0].price >= page.items.at(-1)!.price)
  const found = ask('/v1/products?q=' + encodeURIComponent('삼겹살'))?.body as { items: { name: string }[] }
  assert.ok(found.items.length > 0 && found.items.every(item => item.name.includes('삼겹살')))
  assert.equal(ask('/v1/mock-images/1.svg')?.type, 'image/svg+xml')
  // 쿠폰은 할인 상품에만, 판매가의 10%(100원 단위 내림, 최소 1,000원)로 있다(세일 화면·홈 배너용). 그 밖의 쿠폰 API 는 Prism 이 답한다.
  const saleItem = mockProducts().find(product => (product.originalPrice ?? 0) > product.price)!
  const coupon = (ask(`/v1/products/${saleItem.productId}/coupons`)!.body as { fixedDiscount: number }[])[0]
  assert.equal(coupon.fixedDiscount, Math.max(1000, Math.floor(saleItem.price * 0.1 / 100) * 100))
  const plain = mockProducts().find(product => !product.originalPrice)!
  assert.deepEqual(ask(`/v1/products/${plain.productId}/coupons`)!.body, [])
})

test('만족 비율은 매우 만족해요와 만족해요를 합친 비율이다', () => {
  const s = { veryGood: 66, good: 10, bad: 14, veryBad: 10 }
  assert.equal(reviewCount(s), 100)
  assert.equal(satisfiedPercent(s), 76)
  assert.equal(levelPercent(s, 'bad'), 14)
  assert.equal(satisfiedPercent({ veryGood: 0, good: 0, bad: 0, veryBad: 0 }), null)
  assert.equal(satisfiedPercent(null), null)
})

test('모의 상품 목록은 가격 범위, 가격순 정렬을 지킨다', () => {
  type Item = { price: number }
  const items = (path: string) => (ask(path)!.body as { items: Item[] }).items
  const ranged = items('/v1/products?minPrice=10000&maxPrice=20000&size=50')
  assert.ok(ranged.length > 0 && ranged.every(item => item.price >= 10000 && item.price <= 20000))
  const prices = items('/v1/products?sort=PRICE_ASC&size=50').map(item => item.price)
  assert.deepEqual(prices, prices.toSorted((a, b) => a - b))
})
