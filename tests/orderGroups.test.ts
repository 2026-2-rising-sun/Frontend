import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Order } from '../src/domain/types'
import { formatOrderDate } from '../src/lib/format'
import { ApiError } from '../src/domain/errors'
import type { SheetView } from '../src/domain/orderSheets'
import type { Refund, RefundableTarget } from '../src/domain/refunds'
import {
  couponRefundNote,
  couponReturnNote,
  groupOrders,
  isFullRefund,
  itemActions,
  itemRefund,
  refundEstimate,
  sheetOrLegacy,
} from '../src/features/commerce/orderGroups'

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

const target = (patch: Partial<RefundableTarget>): RefundableTarget => ({
  orderId: '1',
  cartItemId: null,
  productName: '상품',
  quantity: 2,
  refundAmount: 2000,
  refundable: true,
  unavailableReason: null,
  ...patch,
})

test('상품행 버튼 7개 규칙과 취소·환불 내역 분기', () => {
  // 1. 끝난 주문
  for (const status of ['FAILED', 'EXPIRED', 'CANCELLED'] as const) {
    assert.deepEqual(itemActions({ status }, target({})), ['rebuy'])
    assert.deepEqual(itemActions({ status }, undefined, false, true), ['cancelDetail', 'rebuy'])
  }
  // 2. 환불 완료, 취소·환불 내역의 부분 환불(남은 수량이 있어도)
  assert.deepEqual(itemActions({ status: 'REFUNDED' }), ['refundDetail', 'rebuy'])
  assert.deepEqual(
    itemActions({ status: 'PARTIALLY_REFUNDED' }, target({}), false, true),
    ['refundDetail', 'rebuy'],
  )
  // 3. 결제 전
  for (const status of [
    'PENDING_PAYMENT',
    'PAYMENT_CONFIRMING',
    'CANCEL_PENDING',
    'COMPENSATION_PENDING',
  ] as const) {
    assert.deepEqual(itemActions({ status }, target({})), [])
  }
  // 4. 환불 가능하고 남은 수량이 있음
  assert.deepEqual(itemActions({ status: 'PAID' }, target({})), ['refund', 'rebuy'])
  assert.deepEqual(
    itemActions({ status: 'PARTIALLY_REFUNDED' }, target({ refundableQuantity: 1 })),
    ['refund', 'rebuy'],
  )
  // 5. 환불 이력·부분 환불·이미 요청
  assert.deepEqual(
    itemActions({ status: 'PAID' }, target({ refundableQuantity: 0 }), true),
    ['refundDetail', 'rebuy'],
  )
  assert.deepEqual(
    itemActions(
      { status: 'PARTIALLY_REFUNDED' },
      target({ refundable: false, refundableQuantity: 0 }),
    ),
    ['refundDetail', 'rebuy'],
  )
  assert.deepEqual(
    itemActions(
      { status: 'PAID' },
      target({ refundable: false, unavailableReason: 'ALREADY_REQUESTED' }),
    ),
    ['refundDetail', 'rebuy'],
  )
  // 6. 기간 지남
  assert.deepEqual(
    itemActions(
      { status: 'PAID' },
      target({ refundable: false, unavailableReason: 'REFUND_WINDOW_EXPIRED' }),
    ),
    ['windowExpired', 'rebuy'],
  )
  // 7. 그 외(대상 모름, 자동 취소·예전 결제)
  assert.deepEqual(itemActions({ status: 'PAID' }), ['rebuy'])
  assert.deepEqual(
    itemActions(
      { status: 'PAID' },
      target({ refundable: false, unavailableReason: 'SYSTEM_COMPENSATION' }),
    ),
    ['rebuy'],
  )
  assert.deepEqual(
    itemActions(
      { status: 'PAID' },
      target({ refundable: false, unavailableReason: 'LEGACY_REFUND_UNAVAILABLE' }),
    ),
    ['rebuy'],
  )
})

const refund = (
  id: string,
  status: Refund['status'],
  requestedAt: string,
  orderId = '7',
): Refund => ({
  id,
  paymentGroupNumber: 'PG-1',
  status,
  refundAmount: 1000,
  cumulativeRefundAmount: 1000,
  requestedAt,
  resolvedAt: null,
  recovery: null,
  targets: [
    {
      orderId,
      cartItemId: null,
      productId: '1',
      productName: '상품',
      quantity: 1,
      refundAmount: 1000,
    },
  ],
})

test('이 항목의 환불은 처리 중인 것을 먼저, 없으면 가장 최근 것을 고른다', () => {
  const old = refund('1', 'SUCCESS', '2026-12-14T01:00:00Z')
  const newer = refund('2', 'SUCCESS', '2026-12-14T02:00:00Z')
  const processing = refund('3', 'PROCESSING', '2026-12-14T01:30:00Z')
  const other = refund('4', 'PROCESSING', '2026-12-14T03:00:00Z', '8')
  assert.equal(itemRefund([newer, old], 7)?.id, '2')
  assert.equal(itemRefund([old, processing, newer, other], 7)?.id, '3')
  assert.equal(itemRefund([other], 7), undefined)
  assert.equal(itemRefund(undefined, 7), undefined)
})

test('예상 환불 금액: 일부는 단가×수량, 남은 전부는 남은 금액, 필드 없는 예전 응답', () => {
  // 2개 56,980원(쿠폰 3,000원 할인)에서 1개 → 29,990원, 남은 1개 → 26,990원
  const coupon = target({
    quantity: 2,
    unitPrice: 29990,
    refundableQuantity: 2,
    remainingRefundableAmount: 56980,
    refundAmount: 56980,
  })
  assert.equal(refundEstimate(coupon, 1), 29990)
  assert.equal(refundEstimate(coupon, 2), 56980)
  assert.equal(
    refundEstimate(
      target({
        quantity: 2,
        unitPrice: 29990,
        refundableQuantity: 1,
        succeededQuantity: 1,
        remainingRefundableAmount: 26990,
        refundAmount: 56980,
      }),
      1,
    ),
    26990,
  )
  assert.equal(refundEstimate(target({ quantity: 3, refundAmount: 2700 }), 1), 900)
  assert.equal(refundEstimate(target({ quantity: 3, refundAmount: 2700 }), 3), 2700)
})

test('주문 전 수량을 고른 경우만 전체 환불로 본다(이미 환불된 항목은 채운 것으로)', () => {
  const a = target({ orderId: '1', quantity: 2, refundableQuantity: 2 })
  const b = target({ orderId: '2', quantity: 1, refundableQuantity: 1 })
  const done = target({
    orderId: '3',
    quantity: 1,
    refundableQuantity: 0,
    refundable: false,
    unavailableReason: 'ALREADY_REQUESTED',
  })
  const expired = target({
    orderId: '4',
    quantity: 1,
    refundable: false,
    unavailableReason: 'REFUND_WINDOW_EXPIRED',
    refundableQuantity: 1,
  })
  assert.equal(isFullRefund([a, b], { 1: 2, 2: 1 }), true)
  assert.equal(isFullRefund([a, b], { 1: 1, 2: 1 }), false)
  assert.equal(isFullRefund([a, b], { 1: 2 }), false)
  assert.equal(isFullRefund([a, done], { 1: 2 }), true)
  assert.equal(isFullRefund([a, expired], { 1: 2 }), false)
  assert.equal(isFullRefund([a], {}), false)
  // 처리 중(보류) 수량은 남은 수량에서 빠지지만 아직 환불 완료가 아니라 전체가 아니다.
  const held = target({ orderId: '5', quantity: 2, refundableQuantity: 1, succeededQuantity: 0 })
  assert.equal(isFullRefund([held], { 5: 1 }), false)
  // 완료 1 + 이번 1 = 주문 2면 전체
  const half = target({ orderId: '6', quantity: 2, refundableQuantity: 1, succeededQuantity: 1 })
  assert.equal(isFullRefund([half], { 6: 1 }), true)
  assert.equal(
    isFullRefund(
      [
        half,
        target({
          orderId: '7',
          quantity: 1,
          refundableQuantity: 0,
          succeededQuantity: 1,
          refundable: false,
        }),
      ],
      { 6: 1 },
    ),
    true,
  )
})

test('쿠폰 안내 문구는 쿠폰 사용 여부·선택·쿠폰 상태에 맞춰 고른다', () => {
  assert.equal(couponRefundNote(false, true), null)
  assert.equal(couponRefundNote(true, true), '이번 환불이 완료되면 쿠폰이 돌아와요.')
  assert.equal(couponRefundNote(true, false), '이번 환불로는 쿠폰이 돌아오지 않아요.')
  assert.equal(couponReturnNote('PAID', 'C1', 'AVAILABLE'), null)
  assert.equal(couponReturnNote('REFUNDED', null, undefined), null)
  assert.equal(couponReturnNote('REFUNDED', 'C1', 'AVAILABLE'), '사용한 쿠폰이 쿠폰함으로 돌아왔어요.')
  assert.equal(
    couponReturnNote('REFUNDED', 'C1', 'EXPIRED'),
    '사용한 쿠폰이 쿠폰함으로 돌아왔어요. 유효기간이 지나 다시 쓸 수는 없어요.',
  )
  assert.equal(
    couponReturnNote('REFUNDED', 'C1', undefined),
    '주문 전체가 환불되면 사용한 쿠폰은 원래 유효기간 그대로 쿠폰함으로 돌아와요.',
  )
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
