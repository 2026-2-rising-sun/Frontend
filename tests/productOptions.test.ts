import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { product } from '../src/api/http/mappers'
import { findSku, optionGroups } from '../src/features/shopping/productOptions'

const sku = (skuId: string, price: number, ...options: [string, string][]) => ({ skuId, price, options: options.map(([type, value]) => ({ type, value })) })

test('옵션 종류가 하나면 값마다 기본 가격과의 차이를 보여 준다', () => {
  assert.deepEqual(optionGroups([sku('1', 19000, ['COLOR', '흰색']), sku('2', 21000, ['COLOR', '검정'])], 19000), [
    { type: 'COLOR', name: '색상', values: [{ value: '흰색', extraPrice: 0 }, { value: '검정', extraPrice: 2000 }] },
  ])
})

test('종류마다 고른 값이 모두 맞는 SKU만 찾고, 덜 골랐거나 없는 조합이면 찾지 않는다', () => {
  const skus = [sku('1', 100, ['COLOR', '흰색'], ['SIZE', 'M']), sku('2', 100, ['COLOR', '흰색'], ['SIZE', 'L']), sku('3', 120, ['COLOR', '검정'], ['SIZE', 'M'])]
  assert.deepEqual(optionGroups(skus, 100).map(group => [group.name, group.values.map(value => value.value)]), [['색상', ['흰색', '검정']], ['사이즈', ['M', 'L']]])
  assert.equal(findSku(skus, { COLOR: '흰색', SIZE: 'L' })?.skuId, '2')
  assert.equal(findSku(skus, { COLOR: '흰색' }), undefined)
  assert.equal(findSku(skus, { COLOR: '검정', SIZE: 'L' }), undefined)
})

test('옵션 없는 상품은 하나뿐인 SKU를 바로 쓰고, 이전 Core 상품은 SKU가 없다', () => {
  assert.equal(findSku([sku('7', 100)], {})?.skuId, '7')
  assert.equal(findSku([], {}), undefined)
  const dto = { productId: 1, name: '니트', mainImageUrl: null, price: 100, salesStatus: 'ON_SALE' }
  assert.deepEqual(product({ ...dto, version: 2, skus: [{ skuId: 7, options: [], price: 100 }] }).skus, [sku('7', 100)])
  assert.equal(product({ ...dto, version: null, skus: [] }).version, null)
})
