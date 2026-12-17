import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createSellerCoupons } from '../src/api/http/coupons'
import { createHttpClient } from '../src/api/http/client'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
const settings = { name: '가을 쿠폰', fixedDiscount: 1000, issuanceLimit: 100, startsAt: '2026-11-01T00:00:00Z', endsAt: '2026-11-02T00:00:00Z', expiresAt: '2026-11-03T00:00:00Z', skuIds: ['12', '13'] }
test('판매자 쿠폰은 SKU ID를 숫자로 보내고 문자열로 받는다', async () => {
  const calls: { url: string; options?: RequestInit }[] = []
  const coupon = { ...settings, skuIds: [12, 13], id: 'coupon-id', issuedCount: 0 }
  globalThis.fetch = async (url, options) => { calls.push({ url: String(url), options }); return Response.json({ success: true, data: String(url).includes('?') ? { items: [coupon], page: 0, size: 20, totalElements: 1 } : coupon }) }
  const seller = createSellerCoupons(createHttpClient('/api'))
  assert.deepEqual((await seller.create(settings)).skuIds, ['12', '13'])
  assert.equal(calls[0].options?.method, 'POST'); assert.deepEqual(JSON.parse(String(calls[0].options?.body)), { ...settings, skuIds: [12, 13] })
  assert.deepEqual((await seller.get('coupon-id')).skuIds, ['12', '13'])
  assert.deepEqual((await seller.list()).items[0].skuIds, ['12', '13'])
})
