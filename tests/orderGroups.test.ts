import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Order } from '../src/domain/types'
import { formatOrderDate } from '../src/lib/format'
import { ApiError } from '../src/domain/errors'
import type { SheetView } from '../src/domain/orderSheets'
import { groupOrders, itemActions, sheetOrLegacy } from '../src/features/commerce/orderGroups'

const order = (
  orderNumber: string,
  groupNumber: string | null,
  status: Order['status'],
  payableAmount = 1000,
): Order => ({
  orderNumber,
  groupNumber,
  status,
  productName: orderNumber,
  unitPrice: payableAmount,
  quantity: 1,
  totalPrice: payableAmount,
  discountAmount: 0,
  payableAmount,
  ordererName: '구매자',
  orderedAt: '2026-12-12T00:00:00Z',
  expiresAt: null,
  cancelReason: null,
})

test('같은 주문서 번호는 카드 한 장으로 묶고 첫 등장 순서를 지킨다', () => {
  const groups = groupOrders([
    order('OI-1', 'PG-A', 'PAID'),
    order('OI-2', null, 'PAID'),
    order('OI-3', 'PG-A', 'PAID'),
  ])
  assert.deepEqual(groups.map(group => group.key), ['PG-A', 'OI-2'])
  assert.deepEqual(groups[0].orders.map(item => item.orderNumber), ['OI-1', 'OI-3'])
  assert.equal(groups[0].groupNumber, 'PG-A')
  assert.equal(groups[1].groupNumber, null)
  assert.equal(groups[0].path, '/order-sheets/PG-A')
  assert.equal(groups[1].path, '/orders/OI-2')
})

test('모든 상품 주문이 실패·취소일 때만 closed, 확정 환불이 하나라도 있으면 refunded', () => {
  const [failed, mixed, refunded, partial] = groupOrders([
    order('OI-1', 'PG-F', 'FAILED'), order('OI-2', 'PG-F', 'CANCELED'),
    order('OI-3', 'PG-M', 'CANCELED'), order('OI-4', 'PG-M', 'PAID'),
    order('OI-5', 'PG-R', 'REFUNDED'),
    order('OI-6', 'PG-P', 'PAID'), order('OI-7', 'PG-P', 'PARTIALLY_REFUNDED'),
  ])
  assert.deepEqual(
    [failed.closed, mixed.closed, refunded.closed, partial.closed],
    [true, false, false, false],
  )
  assert.deepEqual(
    [failed.refunded, mixed.refunded, refunded.refunded, partial.refunded],
    [false, false, true, true],
  )
})

test('상품행 버튼: 끝난 주문은 재구매(취소·환불 내역은 취소 상세도), 결제 전은 없음, 그 외 재구매', () => {
  for (const status of ['FAILED', 'EXPIRED', 'CANCELLED'] as const) {
    assert.deepEqual(itemActions({ status }), ['rebuy'])
    assert.deepEqual(itemActions({ status }, true), ['cancelDetail', 'rebuy'])
  }
  for (const status of [
    'PENDING_PAYMENT',
    'PAYMENT_CONFIRMING',
    'CANCEL_PENDING',
    'COMPENSATION_PENDING',
  ] as const) {
    assert.deepEqual(itemActions({ status }), [])
    assert.deepEqual(itemActions({ status }, true), [])
  }
  for (const status of ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const) {
    assert.deepEqual(itemActions({ status }), ['rebuy'])
    assert.deepEqual(itemActions({ status }, true), ['rebuy'])
  }
})

test('주문 날짜는 한국 시간 yy.mm.dd(요일)로 보인다', () => {
  assert.equal(formatOrderDate('2026-12-14T03:00:00Z'), '26.12.14(월)')
  assert.equal(formatOrderDate('2026-12-12T16:30:00Z'), '26.12.13(일)')
})

test('카드 주문서 조회는 404만 예전 결제 묶음(null)으로 보고 그 밖의 오류는 다시 던진다', async () => {
  const view = { order: { orderNumber: 'PG-1' } } as SheetView
  assert.equal(await sheetOrLegacy(async () => view), view)
  assert.equal(await sheetOrLegacy(async () => { throw new ApiError('NOT_FOUND', '없음') }), null)
  await assert.rejects(sheetOrLegacy(async () => { throw new ApiError('NETWORK', '끊김') }), /끊김/)
  await assert.rejects(sheetOrLegacy(async () => { throw new ApiError('UNKNOWN', '오류') }), /오류/)
})
