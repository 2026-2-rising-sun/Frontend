import { isApiError } from '../../domain/errors'
import type { SheetItem, SheetView } from '../../domain/orderSheets'
import type { MemberCoupon } from '../../domain/coupons'
import { refundPending, type Refund, type RefundableTarget } from '../../domain/refunds'
import type { Order, OrderStatus } from '../../domain/types'

/** 주문 내역 카드 한 장. 같은 주문서(groupNumber)의 상품 주문을 묶는다. */
export interface OrderGroup {
  key: string
  groupNumber: string | null
  orders: Order[]
  /** 모든 상품 주문이 실패·취소(만료 포함)면 주문 내역에서 빼고 취소·환불 내역 "취소" 탭으로 보낸다. */
  closed: boolean
  /** 환불이 확정된 상품 주문이 있다(처리 중 환불은 주문 상태를 바꾸지 않아 여기 잡히지 않는다). */
  refunded: boolean
  path: string
}

// mappers.ts가 Backend의 CANCELLED·EXPIRED를 모두 CANCELED로 바꾼다.
const CLOSED: OrderStatus[] = ['FAILED', 'CANCELED']

/** 목록 순서(첫 등장 순)를 지키며 묶는다. groupNumber가 없으면 상품 주문 1건이 카드 1장이다. */
export function groupOrders(orders: Order[]): OrderGroup[] {
  const groups = new Map<string, Order[]>()
  for (const order of orders) {
    const key = order.groupNumber || order.orderNumber
    groups.set(key, [...(groups.get(key) ?? []), order])
  }
  return [...groups].map(([key, items]) => {
    const groupNumber = items[0].groupNumber || null
    return {
      key,
      groupNumber,
      orders: items,
      closed: items.every(order => CLOSED.includes(order.status)),
      refunded: items.some(order =>
        order.status === 'REFUNDED' || order.status === 'PARTIALLY_REFUNDED',
      ),
      path: groupNumber
        ? `/order-sheets/${encodeURIComponent(groupNumber)}`
        : `/orders/${encodeURIComponent(key)}`,
    }
  })
}

/** 카드의 주문서 조회. 404(예전 결제 묶음은 주문서가 없다)만 null로 확정하고, 그 밖의 오류는 다시 던져 재시도할 수 있게 한다. */
export async function sheetOrLegacy(get: () => Promise<SheetView>): Promise<SheetView | null> {
  try {
    return await get()
  } catch (cause) {
    if (isApiError(cause) && cause.code === 'NOT_FOUND') return null
    throw cause
  }
}

export const ITEM_STATUS_LABEL: Record<SheetItem['status'], string> = {
  PENDING_PAYMENT: '결제 대기',
  PAYMENT_CONFIRMING: '결제 확인 중',
  PAID: '결제 완료',
  CANCEL_PENDING: '취소 처리 중',
  PARTIALLY_REFUNDED: '부분 환불',
  REFUNDED: '환불 완료',
  FAILED: '결제 실패',
  EXPIRED: '기한 만료',
  CANCELLED: '주문 취소',
  COMPENSATION_PENDING: '취소 처리 중',
}

export type ItemAction = 'refund' | 'refundDetail' | 'windowExpired' | 'cancelDetail' | 'rebuy'
const ENDED: SheetItem['status'][] = ['FAILED', 'EXPIRED', 'CANCELLED']

/**
 * 상품행 아래 버튼. 상품 상태마다 하나의 흐름이고, 순서대로 첫 규칙을 쓴다.
 * 결제 전 주문은 주문서 단위 버튼(이어서 결제·주문 취소)이 맡아 여기서는 버튼이 없다.
 * target: refundable-targets 응답 중 이 항목(orderId = orderItemId), hasRefund: 환불 이력에 이 항목이 있는지.
 * claims: 취소·환불 내역 화면. 끝난 주문에 "취소 상세"를 붙이고 부분 환불은 환불 상세로 보낸다.
 */
export function itemActions(
  item: Pick<SheetItem, 'status'>,
  target?: RefundableTarget,
  hasRefund = false,
  claims = false,
): ItemAction[] {
  if (ENDED.includes(item.status)) return claims ? ['cancelDetail', 'rebuy'] : ['rebuy']
  const isRefundedItem =
    item.status === 'REFUNDED' || (claims && item.status === 'PARTIALLY_REFUNDED')
  if (isRefundedItem) return ['refundDetail', 'rebuy']
  if (item.status !== 'PAID' && item.status !== 'PARTIALLY_REFUNDED') return []
  const canRefund = target?.refundable && (target.refundableQuantity ?? target.quantity) > 0
  if (canRefund) return ['refund', 'rebuy']
  const hasRefundHistory =
    hasRefund ||
    item.status === 'PARTIALLY_REFUNDED' ||
    target?.unavailableReason === 'ALREADY_REQUESTED'
  if (hasRefundHistory) return ['refundDetail', 'rebuy']
  if (target?.unavailableReason === 'REFUND_WINDOW_EXPIRED') return ['windowExpired', 'rebuy']
  return ['rebuy']
}

/** 이 항목의 환불: 처리 중인 것이 있으면 그것, 없으면 가장 최근 것. 옛 완료 건이 새 처리 중 건을 가리지 않게 한다. */
export function itemRefund(history: Refund[] | undefined, orderItemId: number): Refund | undefined {
  const mine = (history ?? []).filter(refund =>
    refund.targets.some(target => target.orderId === String(orderItemId)),
  )
  const latest = (list: Refund[]) =>
    list.reduce<Refund | undefined>((last, refund) => {
      const isNewer = !last || Date.parse(refund.requestedAt) > Date.parse(last.requestedAt)
      return isNewer ? refund : last
    }, undefined)
  return latest(mine.filter(refundPending)) ?? latest(mine)
}

/**
 * 예상 환불 금액. Backend 규칙과 같이 단가×수량과 남은 실결제액 중 작은 값,
 * 남은 수량 전부면 남은 금액 전부(최종 금액은 접수 때 서버가 정한다).
 */
export function refundEstimate(target: RefundableTarget, quantity: number) {
  const remaining = target.remainingRefundableAmount ?? target.refundAmount
  const max = target.refundableQuantity ?? target.quantity
  return quantity >= max
    ? remaining
    : Math.min((target.unitPrice ?? Math.floor(remaining / max)) * quantity, remaining)
}

/**
 * 이번 선택이 끝나면 주문 전 수량이 환불 완료되는지. 쿠폰은 주문 전 수량 환불이 성공했을 때만 돌아온다.
 * 항목마다 환불 완료 수량(succeededQuantity) + 이번 선택 수량 ≥ 주문 수량이어야 한다.
 * refundableQuantity는 처리 중(보류) 수량도 빠진 값이라 쓰지 않는다.
 * succeededQuantity가 없는 예전 응답은 남은 수량을 모두 골랐는지로 판단한다.
 */
export function isFullRefund(targets: RefundableTarget[], selected: Record<string, number>) {
  const done = (target: RefundableTarget) => {
    const picked = selected[target.orderId] ?? 0
    if (target.succeededQuantity !== undefined) {
      return target.succeededQuantity + picked >= target.quantity
    }
    return picked >= (target.refundableQuantity ?? (target.refundable ? target.quantity : 0))
  }
  return Object.values(selected).some(quantity => quantity > 0) && targets.every(done)
}

/** 환불 요청 펼침에서 예상 환불 금액 아래 한 줄. 쿠폰을 안 쓴 주문이면 null. */
export const couponRefundNote = (hasCoupon: boolean, full: boolean) =>
  !hasCoupon
    ? null
    : full
      ? '이번 환불이 완료되면 쿠폰이 돌아와요.'
      : '이번 환불로는 쿠폰이 돌아오지 않아요.'

/**
 * 전체 환불된 주문서의 쿠폰 안내. 내 쿠폰 상태로 돌아온 것을 확인하면 확정 문장, 확인할 수 없으면 규칙 문장.
 * 환불 완료가 아니거나 쿠폰을 안 썼으면 null.
 */
export function couponReturnNote(
  sheetStatus: string,
  couponId: string | null,
  couponStatus: MemberCoupon['status'] | undefined,
) {
  if (sheetStatus !== 'REFUNDED' || !couponId) return null
  if (couponStatus === 'AVAILABLE') return '사용한 쿠폰이 쿠폰함으로 돌아왔어요.'
  if (couponStatus === 'EXPIRED') {
    return '사용한 쿠폰이 쿠폰함으로 돌아왔어요. 유효기간이 지나 다시 쓸 수는 없어요.'
  }
  return '주문 전체가 환불되면 사용한 쿠폰은 원래 유효기간 그대로 쿠폰함으로 돌아와요.'
}
