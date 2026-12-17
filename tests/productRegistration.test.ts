import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { normalizeProductRegistration, restoreProductRegistration, parseProductCreateResult, validateProductRegistration } from '../src/domain/productRegistration'

const image = new File(['image'], 'image.png', { type: 'image/png' })
const payload = { name: '상품', description: '설명', category: 'FASHION' as const, skus: [{ options: [] as { type: string; value: string }[], price: 1, initialStock: 0 }] }

test('단일 상품의 옵션 생략과 재고 0·int32 상한을 허용한다', () => {
  assert.equal(validateProductRegistration(payload, image), null)
  assert.equal(validateProductRegistration({ ...payload, skus: [{ options: [], price: Number.MAX_SAFE_INTEGER, initialStock: 2147483647 }] }, image), null)
  assert.deepEqual(normalizeProductRegistration({ ...payload, name: ' 상품 ' }), payload)
})

test('가격과 재고의 소수·음수·NaN·안전 범위 초과를 거절한다', () => {
  for (const price of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.match(validateProductRegistration({ ...payload, skus: [{ ...payload.skus[0], price }] }, image)!, /가격/)
  }
  for (const initialStock of [-1, 0.5, NaN, Infinity, 2147483648]) {
    assert.match(validateProductRegistration({ ...payload, skus: [{ ...payload.skus[0], initialStock }] }, image)!, /재고/)
  }
})

test('옵션이 여러 개면 같은 종류와 서로 다른 조합이 필요하고 100개로 제한한다', () => {
  const sku = (...values: string[]) => ({ options: values.map((value, i) => ({ type: ['COLOR', 'SIZE'][i], value })), price: 1, initialStock: 0 })
  const check = (...skus: typeof payload.skus) => validateProductRegistration(normalizeProductRegistration({ ...payload, skus }), image)
  assert.equal(check(sku('검정', 'M'), sku('검정', 'L')), null)
  assert.match(check(sku('검정', 'M'), sku(' 검정 ', 'M'))!, /같은 옵션 조합/)
  assert.match(check(sku(), sku())!, /옵션 종류/)
  assert.match(check(sku('검정'), sku('검정', 'M'))!, /같은 종류/)
  assert.match(check(sku('검정'), sku(' '))!, /색상 값/)
  const hundred = Array.from({ length: 100 }, (_, i) => sku(String(i)))
  assert.equal(check(...hundred), null)
  assert.match(check(...hundred, sku('100'))!, /100/)
  assert.match(check()!, /1~/)
})

test('상품 필수값·이미지 누락·빈 파일·형식·크기 오류를 거절한다', () => {
  assert.match(validateProductRegistration({ ...payload, name: '' }, image)!, /상품명/)
  assert.match(validateProductRegistration({ ...payload, description: '' }, image)!, /상품 설명/)
  assert.match(validateProductRegistration({ ...payload, category: null }, image)!, /카테고리/)
  assert.match(validateProductRegistration(payload, null)!, /대표 이미지/)
  for (const file of [new File([], 'empty.png', { type: 'image/png' }), new File(['gif'], 'image.gif', { type: 'image/gif' }), new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' })]) {
    assert.ok(validateProductRegistration(payload, file))
  }
})

test('다시 시도할 입력은 카테고리까지 복구한다', () => {
  assert.deepEqual(restoreProductRegistration(JSON.parse(JSON.stringify(payload))), payload)
  assert.throws(() => restoreProductRegistration({ ...payload, category: 'UNKNOWN' }))
})

test('응답의 잘못된 상태·중복 SKU·부정확한 식별자는 성공으로 처리하지 않는다', () => {
  const sku = { skuId: 1, options: [], price: 1, available: 0 }
  const result = { productId: 1, status: 'READY', skus: [sku] }
  assert.equal(parseProductCreateResult(result).skus[0].skuId, '1')
  assert.deepEqual(parseProductCreateResult(parseProductCreateResult(result)), parseProductCreateResult(result)) // 보관한 결과도 다시 읽는다
  for (const value of [null, { ...result, productId: Number.MAX_SAFE_INTEGER + 1 }, { ...result, status: 'UNKNOWN' },
    { ...result, skus: [] }, { ...result, skus: [sku, sku] }, { ...result, skus: [{ ...sku, options: null }] }]) {
    assert.throws(() => parseProductCreateResult(value), { code: 'UNKNOWN' })
  }
})
