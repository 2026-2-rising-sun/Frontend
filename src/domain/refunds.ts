export type RefundStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED'
export interface RefundReceipt { requestId: number; status: RefundStatus; amount: number }
export interface Refund extends RefundReceipt {
  requestedAt: string
  /** 처리 중이면 null */
  completedAt: string | null
  /** amount 에 포함된 배송비. 이전 응답에는 없다. */
  shippingAmount?: number
  items: { orderItemId: number; quantity: number; amount: number }[]
}
export interface RefundItemInput { orderItemId: number; quantity: number }
export interface RefundsPort {
  /** 접수만 하고 PENDING 을 돌려준다. 실패한 환불을 다시 신청하려면 새 키를 쓴다. */
  request(orderNumber: string, items: RefundItemInput[], key: string): Promise<RefundReceipt>
  /** 최근 신청부터 */
  list(orderNumber: string): Promise<Refund[]>
}
export const REFUND_STATUS_LABEL: Record<RefundStatus, string> = {
  PENDING: '환불 처리 중', SUCCEEDED: '환불 완료', FAILED: '환불 실패',
}
/** 이 품목의 환불. 처리 중인 것이 있으면 그것, 없으면 가장 최근 것. */
export function itemRefund(refunds: Refund[] | undefined, orderItemId: number): Refund | undefined {
  const mine = (refunds ?? []).filter(refund => refund.items.some(item => item.orderItemId === orderItemId))
  return mine.find(refund => refund.status === 'PENDING') ?? mine[0]
}
/** 거래 알림(REFUND)도 같은 주소로 연결한다. */
export const refundPath = (orderNumber: string, requestId: number) =>
  `/payment-groups/${encodeURIComponent(orderNumber)}/refunds/${requestId}`
