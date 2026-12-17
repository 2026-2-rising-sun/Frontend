import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import { requestIdentity } from '../src/features/commerce/checkoutRecovery'
Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
test('쿠폰 견적은 정책 ID로 요청해 0원 견적을 보존하고, 쿠폰이 바뀌면 요청 키도 바뀐다', async () => {
  const calls: URL[] = []
  globalThis.fetch = async url => {
    calls.push(new URL(String(url)))
    return Response.json({
      unitPrice: 500, totalAmount: 1000, discountAmount: 1000, payableAmount: 0,
      orderable: true, couponId: 'policy-coupon',
    })
  }
  const quote = await createHttpApi('/api').orders.checkout('12', 2, 'policy-coupon')
  assert.equal(quote.payableAmount, 0)
  assert.equal(calls[0].searchParams.get('couponId'), 'policy-coupon')
  const input = { productId: '12', quantity: 2, expectedUnitPrice: 500, couponId: 'policy-coupon' }
  const identity = requestIdentity('coupon-test-member', 'direct-order', input)
  assert.equal(requestIdentity('coupon-test-member', 'direct-order', input).key, identity.key)
  assert.notEqual(requestIdentity('coupon-test-member', 'direct-order', { ...input, couponId: 'another-policy' }).key, identity.key)
})
