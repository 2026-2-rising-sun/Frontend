import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { CartItem } from '../src/domain/ports'
import { cartTotals, groupBySeller } from '../src/features/commerce/cartTotals'

const row = (skuId: string, sellerId: string | undefined, unitPrice: number, quantity = 1): CartItem =>
  ({ skuId, productId: skuId, quantity, unitPrice, available: 9, sellerId, status: 'ORDERABLE', product: null })

test('판매자 한 곳은 배송비 3,000원 한 번', () => {
  const items = [row('1', 's1', 10000, 2), row('2', 's1', 5000)]
  assert.deepEqual(cartTotals(items, ['1', '2']), { productAmount: 25000, shippingFee: 3000, paymentAmount: 28000 })
})

test('판매자 두 곳은 배송비 6,000원, 선택하지 않은 판매자는 빠진다', () => {
  const items = [row('1', 's1', 10000), row('2', 's2', 5000)]
  assert.deepEqual(cartTotals(items, ['1', '2']), { productAmount: 15000, shippingFee: 6000, paymentAmount: 21000 })
  assert.deepEqual(cartTotals(items, ['2']), { productAmount: 5000, shippingFee: 3000, paymentAmount: 8000 })
  assert.deepEqual(cartTotals(items, []), { productAmount: 0, shippingFee: 0, paymentAmount: 0 })
})

test('할인된 단가(unitPrice)로 계산한다', () => {
  const items = [{ ...row('1', 's1', 8000, 2), originalPrice: 10000 }]
  assert.equal(cartTotals(items, ['1']).paymentAmount, 19000)
})

test('판매자별로 묶고 브랜드명은 처음 있는 값을 쓴다', () => {
  const bundles = groupBySeller([row('1', 's1', 1), { ...row('2', 's2', 1), brandName: '드넬' }, row('3', 's1', 1)])
  assert.deepEqual(bundles.map(b => [b.sellerId, b.brandName, b.items.length]), [['s1', null, 2], ['s2', '드넬', 1]])
})
