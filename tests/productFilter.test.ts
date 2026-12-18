import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { hasFilter, readFilter, writeFilter } from '../src/features/shopping/productFilter'

test('정렬과 필터는 주소에 담기고, 기본값은 주소에서 빠진다', () => {
  assert.deepEqual(readFilter(new URLSearchParams('')), { sort: 'RANKING', minPrice: undefined, maxPrice: undefined, brand: undefined, onSale: false, today: false, keyword: undefined })
  assert.deepEqual(readFilter(new URLSearchParams('sort=PRICE_ASC&min=10000&max=20000')), { sort: 'PRICE_ASC', minPrice: 10000, maxPrice: 20000, brand: undefined, onSale: false, today: false, keyword: undefined })
  assert.equal(readFilter(new URLSearchParams('sort=WRONG&min=-5')).sort, 'RANKING')
  assert.equal(readFilter(new URLSearchParams('sort=SALES')).sort, 'RANKING') // 계약에 없는 정렬은 보내지 않는다
  assert.equal(readFilter(new URLSearchParams('min=-5')).minPrice, undefined)
  const written = writeFilter(new URLSearchParams('q=니트&sort=LATEST'), { sort: 'RANKING', minPrice: 80000 })
  assert.equal(written.toString(), 'q=%EB%8B%88%ED%8A%B8&min=80000')
})

test('브랜드·혜택·재검색어도 주소로 쓰고 읽으면 그대로 돌아온다', () => {
  const filter = { sort: 'LATEST' as const, minPrice: 10000, maxPrice: 20000, brand: '으뜸한돈', onSale: true, today: true, keyword: '삼겹살' }
  const params = writeFilter(new URLSearchParams(), filter)
  assert.equal(params.get('brand'), '으뜸한돈')
  assert.equal(params.get('sale'), '1')
  assert.equal(params.get('today'), '1')
  assert.deepEqual(readFilter(params), filter)
  // 끄거나 비우면 주소에서 빠진다
  const cleared = writeFilter(params, { sort: 'LATEST', onSale: false, today: false, keyword: '  ' })
  assert.equal(cleared.toString(), 'sort=LATEST')
})

test('정렬만 있으면 필터가 걸린 것이 아니다', () => {
  assert.equal(hasFilter({ sort: 'LATEST' }), false)
  assert.equal(hasFilter({ sort: 'RANKING', today: true }), true)
  assert.equal(hasFilter({ sort: 'RANKING', maxPrice: 0 }), true)
})
