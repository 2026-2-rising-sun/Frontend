export type RefundStatus = 'PROCESSING' | 'UNKNOWN' | 'SUCCESS' | 'FAILED'
export interface RefundTarget {
  cartItemId: string | null
  orderId: string
  productId: string
  productName: string
  quantity: number
  refundAmount: number
}
export interface RefundSummary {
  id: string
  refundAmount: number
  cumulativeRefundAmount: number
  status: RefundStatus
  requestedAt: string
  resolvedAt: string | null
  targets: RefundTarget[]
  recovery: { retryCount: number; retryExhausted: boolean; nextActionAt: string } | null
}
export interface Refund extends RefundSummary { paymentGroupNumber: string }
export interface RefundableTarget {
  orderId: string
  cartItemId: string | null
  productName: string
  quantity: number
  refundAmount: number
  refundable: boolean
  unavailableReason:
    | 'PAYMENT_NOT_COMPLETED'
    | 'REFUND_WINDOW_EXPIRED'
    | 'ALREADY_REQUESTED'
    | 'CART_ITEM_UNAVAILABLE'
    | 'CART_ITEM_AMBIGUOUS'
    | 'SYSTEM_COMPENSATION'
    | 'LEGACY_REFUND_UNAVAILABLE'
    | null
  /** 계약(dev 6c254cba)에는 있으나 예전 응답·대역에는 없을 수 있다. 없으면 quantity·refundAmount로 대신한다. */
  unitPrice?: number
  refundableQuantity?: number
  /** 환불이 끝난 수량 */
  succeededQuantity?: number
  remainingRefundableAmount?: number
}
export interface RefundsPort {
  targets(groupNumber: string): Promise<RefundableTarget[]>
  requestSelected(groupNumber: string, cartItemIds: string[], idempotencyKey: string): Promise<Refund>
  /** 주문 항목(orderId)별 수량 환불. quantity는 그 항목의 남은 수량 이하. */
  requestItems(
    groupNumber: string,
    items: { orderId: string; quantity: number }[],
    idempotencyKey: string,
  ): Promise<Refund>
  list(groupNumber: string): Promise<Refund[]>
  get(groupNumber: string, id: string): Promise<Refund>
  requestFull(groupNumber: string, idempotencyKey: string): Promise<Refund>
  listSeller(params?: { page?: number; size?: number }): Promise<RefundSummary[]>
  getSeller(id: string): Promise<RefundSummary>
}
export const refundPending = (refund: RefundSummary) => refund.status === 'PROCESSING' || refund.status === 'UNKNOWN'
export const remainingRefundAmount = (paid: number, refunds: Refund[]) =>
  Math.max(0, paid - Math.max(0, ...refunds.map((refund) => refund.cumulativeRefundAmount)))
export const REFUND_STATUS_LABEL: Record<RefundStatus, string> = {
  PROCESSING: '환불 처리 중', UNKNOWN: '환불 결과 확인 중', SUCCESS: '환불 완료', FAILED: '환불 실패',
}
