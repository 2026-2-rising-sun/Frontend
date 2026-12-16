import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { order, type OrderDto } from '../src/api/http/mappers'
import { ApiError } from '../src/domain/errors'

const dto: OrderDto = {
  orderNumber: 'OI-1',
  groupNumber: 'PG-1',
  productName: '상품',
  unitPrice: 1000,
  quantity: 2,
  totalAmount: 2000,
  discountAmount: 500,
  payableAmount: 1500,
  createdAt: '2026-12-12T00:00:00Z',
  expiresAt: null,
  status: 'PAID',
}

test('주문 매퍼는 취소·만료를 CANCELED로 합치고 환불 완료는 그대로 둔다', () => {
  assert.equal(order({ ...dto, status: 'CANCELLED' }).status, 'CANCELED')
  assert.equal(order({ ...dto, status: 'EXPIRED' }).status, 'CANCELED')
  assert.equal(order({ ...dto, status: 'REFUNDED' }).status, 'REFUNDED')
})

test('주문 매퍼는 할인액이 없으면 0, 결제액이 없으면 상품 금액으로 둔다', () => {
  const { discountAmount: _d, payableAmount: _p, ...bare } = dto
  const mapped = order(bare)
  assert.equal(mapped.discountAmount, 0)
  assert.equal(mapped.payableAmount, 2000)
  assert.equal(order(dto).discountAmount, 500)
  assert.equal(order(dto).payableAmount, 1500)
  assert.equal(order({ ...dto, discountAmount: 2000, payableAmount: 0 }).payableAmount, 0)
})

test('주문 매퍼는 모르는 상태를 ApiError로 거부한다', () => {
  assert.throws(() => order({ ...dto, status: 'SHIPPED' }), ApiError)
})
