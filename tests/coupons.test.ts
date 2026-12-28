import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createCoupons } from '../src/api/http/coupons'
import { createHttpClient } from '../src/api/http/client'
import { claimMessage, type MemberCoupon } from '../src/domain/coupons'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
test('쿠폰 경로·페이지와 공개 상품 조회 권한을 분리하고 기존 수령 응답을 지원한다', async () => {
  const calls: { url: URL; options?: RequestInit }[] = []
  globalThis.fetch = async (url, options) => { calls.push({ url: new URL(String(url)), options }); return Response.json({ success: true, data: String(url).includes('claims') ? { id: 'member-coupon', couponId: 'policy-coupon', status: 'AVAILABLE', skuIds: [101] } : [] }, { status: 200 }) }
  const coupons = createCoupons(createHttpClient('/api', { accessToken: () => 'token', unauthorized() {} }))
  await coupons.available(2); await coupons.mine(3); await coupons.product('12'); const owned = await coupons.claim('policy-coupon') as MemberCoupon
  assert.equal(calls[0].url.pathname, '/api/commercecore/v1/coupons'); assert.equal(calls[0].url.searchParams.get('page'), '2')
  assert.equal(calls[1].url.pathname, '/api/commercecore/v1/me/coupons'); assert.equal(calls[1].url.searchParams.get('page'), '3')
  assert.equal(calls[2].url.pathname, '/api/catalog/v1/products/12/coupons'); assert.equal(new Headers(calls[2].options?.headers).has('Authorization'), false)
  assert.equal(calls[3].options?.method, 'POST'); assert.equal(owned.couponId, 'policy-coupon'); assert.notEqual(owned.id, owned.couponId); assert.deepEqual(owned.skuIds, ['101'])
  assert.equal(claimMessage(owned), '쿠폰을 받았어요.')
})

test('쿠폰 받기는 접수(202)와 이미 신청함(200)을 받은 쿠폰으로 바꾸지 않고 각각 안내한다', async () => {
  const coupons = createCoupons(createHttpClient('/api', { accessToken: () => 'token', unauthorized() {} }))
  for (const [httpStatus, status, message] of [[202, 'ACCEPTED', '신청했어요. 발급되면 알림으로 알려드려요.'], [200, 'ALREADY_REQUESTED', '이미 신청한 쿠폰이에요.']] as const) {
    globalThis.fetch = async () => Response.json({ success: true, data: { couponId: 'policy-coupon', status }, error: null }, { status: httpStatus })
    const result = await coupons.claim('policy-coupon')
    assert.deepEqual(result, { couponId: 'policy-coupon', status })
    assert.equal(claimMessage(result), message)
  }
})
