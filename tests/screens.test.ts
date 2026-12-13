import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { entryOf, screenOf } from '../src/analytics/screens'

test('경로 패턴으로 화면 이름을 정한다', () => {
  assert.equal(screenOf('/'), 'HOME')
  assert.equal(screenOf('/products/12'), 'PRODUCT_DETAIL')
  assert.equal(screenOf('/cart'), 'CART')
  assert.equal(screenOf('/checkout'), 'CHECKOUT')
  assert.equal(screenOf('/checkout/cart'), 'CHECKOUT')
  assert.equal(screenOf('/order-sheets/A1/payment-return'), 'CHECKOUT')
  assert.equal(screenOf('/orders/A1'), 'ORDER_RESULT')
  assert.equal(screenOf('/payment-groups/G1'), 'ORDER_RESULT')
  assert.equal(screenOf('/coupons'), 'COUPONS')
  assert.equal(screenOf('/lives/3'), 'LIVE')
  assert.equal(screenOf('/today'), 'LIVE')
})

test('주문 조회와 환불 상세 같은 나머지 화면은 OTHER', () => {
  assert.equal(screenOf('/orders/lookup'), 'OTHER')
  assert.equal(screenOf('/orders/claims'), 'OTHER')
  assert.equal(screenOf('/payment-groups/G1/refunds/9'), 'OTHER')
  assert.equal(screenOf('/login'), 'OTHER')
  assert.equal(screenOf('/notifications'), 'OTHER')
  assert.equal(screenOf('/categories/food'), 'OTHER')
  assert.equal(screenOf('/ranking'), 'OTHER')
  assert.equal(screenOf('/exhibitions'), 'OTHER')
  assert.equal(screenOf('/exhibitions/7'), 'OTHER')
  assert.equal(screenOf('/sale'), 'OTHER')
})

test('상품 상세의 유입 경로는 직전 화면으로 정한다', () => {
  assert.equal(entryOf(undefined), 'DIRECT')
  assert.equal(entryOf('HOME'), 'HOME')
  assert.equal(entryOf('CART'), 'CART')
  assert.equal(entryOf('COUPONS'), 'OTHER')
})
