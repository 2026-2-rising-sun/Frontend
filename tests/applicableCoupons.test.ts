import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allMyCoupons, applicableCoupons } from '../src/features/coupons/applicableCoupons'
import type { MemberCoupon } from '../src/domain/coupons'
import type { OrderItem } from '../src/domain/orders'
const coupon = (id: string, overrides: Partial<MemberCoupon> = {}): MemberCoupon => ({ id, couponId: `policy-${id}`, name: id, fixedDiscount: 1000, status: 'AVAILABLE', claimedAt: '2026-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z', skuIds: ['101'], ...overrides })
const item = (skuId: string, memberCouponId: string | null = null) => ({ skuId, memberCouponId }) as OrderItem
test('내 쿠폰을 마지막 쪽까지 읽고, 조회에 실패하면 빈 목록으로 바꾸지 않는다', async () => {
  const pages = [Array.from({ length: 20 }, (_, i) => coupon(String(i))), [coupon('last')]]
  assert.equal((await allMyCoupons(async page => pages[page ?? 0])).length, 21)
  await assert.rejects(allMyCoupons(async () => { throw new Error('offline') }), /offline/)
})
test('이 SKU에 쓸 수 있고 사용 가능하며 기한이 남은 쿠폰만 고른다', () => {
  const target = item('101')
  const coupons = [coupon('ok'), coupon('other-sku', { skuIds: ['102'] }), coupon('used', { status: 'USED' }), coupon('expired', { expiresAt: '2000-01-01T00:00:00Z' })]
  assert.deepEqual(applicableCoupons(coupons, target, [target]).map(c => c.id), ['ok'])
})
test('다른 품목에 고른 쿠폰은 빼고, 이 품목에 적용한 쿠폰은 예약 상태여도 보여 준다', () => {
  const first = item('101', 'a'); const second = item('102')
  const coupons = [coupon('a', { status: 'RESERVED', skuIds: ['101', '102'] }), coupon('b', { skuIds: ['102'] })]
  assert.deepEqual(applicableCoupons(coupons, first, [first, second]).map(c => c.id), ['a'])
  assert.deepEqual(applicableCoupons(coupons, second, [first, second]).map(c => c.id), ['b'])
  const draft = [coupon('a', { skuIds: ['101', '102'] })]
  assert.deepEqual(applicableCoupons(draft, second, [first, second]), [])
})
