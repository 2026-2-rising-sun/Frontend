import type { CartSelection } from './types'

// 타입은 Backend contracts/api/commercecore-service.yaml(dev 6c254cba)의
// RelayPaymentState·RelayOrderSheet를 따른다.
export type SheetStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'PAID'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'PARTIALLY_REFUNDED'
  | 'CANCEL_PENDING'
  | 'COMPENSATION_PENDING'
export type PgProvider = 'TOSS' | 'MOCK_2'
export interface SheetCompensation {
  requestId: string
  status: 'REQUESTED' | 'UNKNOWN' | 'COMPLETED' | 'FAILED'
  outcome: 'UNKNOWN' | 'SUCCEEDED' | 'FAILED' | 'NO_CHARGE' | null
  completedAt: string | null
}
export interface SheetPayment {
  orderNumber: string
  orderStatus: SheetStatus
  paymentId: number | null
  paymentStatus: string
  pgOrderId: string | null
  pgProvider: PgProvider | null
  amount: number
  expiresAt: string
  processingExpiresAt: string | null
  refundStatus: 'REQUESTED' | 'UNKNOWN' | 'COMPLETED' | 'SUCCEEDED' | 'FAILED' | null
  compensation?: SheetCompensation | null
}
export interface SheetItem {
  orderItemId: number
  skuId: number
  productId: number
  productName: string
  sellerId: string
  mainImageUrl: string | null
  selectedOptions: string | null
  quantity: number
  unitPrice: number
  totalAmount: number
  discountAmount: number
  payableAmount: number
  sourceCartItemId: number | null
  sourceCartVersion: number | null
  status:
    | 'PENDING_PAYMENT'
    | 'PAYMENT_CONFIRMING'
    | 'PAID'
    | 'CANCEL_PENDING'
    | 'PARTIALLY_REFUNDED'
    | 'REFUNDED'
    | 'FAILED'
    | 'EXPIRED'
    | 'CANCELLED'
    | 'COMPENSATION_PENDING'
}
export interface OrderSheet {
  orderNumber: string
  status: SheetStatus
  failureReason: string | null
  totalAmount: number
  discountAmount: number
  payableAmount: number
  expiresAt: string
  processingExpiresAt: string | null
  paymentId: number | null
  couponId: string | null
  couponOrderItemId: number | null
  items: SheetItem[]
  /** 주문 일시. Backend#508 머지 전 응답에는 없다. */
  createdAt?: string
}
export interface SheetView {
  order: OrderSheet
  payment: SheetPayment
}
export type SheetInput = (
  | { items: { skuId: string; quantity: number }[]; cartItems?: never }
  | { cartItems: CartSelection[]; items?: never }
) & {
  buyerName: string
  buyerPhone: string
  expectedAmount: number
  couponId?: string
  couponSkuId?: string
}
export interface AuthenticatedPayment {
  paymentKey: string
  pgOrderId: string
  amount: number
}
export interface OrderSheetsPort {
  create(input: SheetInput, key: string): Promise<SheetView>
  active(): Promise<SheetView | null>
  get(number: string): Promise<SheetView>
  prepare(number: string): Promise<SheetPayment>
  checkout(number: string): Promise<SheetPayment>
  approve(number: string, input: AuthenticatedPayment, key: string): Promise<SheetPayment>
  cancel(number: string): Promise<void>
}
/** 실제 SDK 구현은 팀원 인증 계약을 받은 뒤 연결한다. 준비 응답을 인증 결과로 만들지 않는다. */
export interface PaymentAuthentication {
  label?: string
  authenticate(input: {
    orderNumber: string
    pgOrderId: string
    amount: number
    pgProvider: PgProvider
    signal?: AbortSignal
  }): Promise<AuthenticatedPayment | null>
}
/** PG별 결제창. Payment가 결제창마다 PG를 고르므로(TOSS 장애 시 MOCK_2) 결제창 응답의 pgProvider로 고른다. */
export type PaymentAuthentications = Partial<Record<PgProvider, PaymentAuthentication>>
const PG_PROVIDERS: readonly string[] = ['TOSS', 'MOCK_2'] satisfies PgProvider[]
export const isPgProvider = (value: unknown): value is PgProvider =>
  typeof value === 'string' && PG_PROVIDERS.includes(value)
/** null·모르는 pgProvider거나 그 PG의 결제창 설정이 없으면 null(결제를 시작하지 않는다). */
export const authenticationFor = (
  authentications: PaymentAuthentications | null,
  pgProvider: unknown,
) => (isPgProvider(pgProvider) ? (authentications?.[pgProvider] ?? null) : null)
/** 결제창(checkouts) 응답으로 이번에 열 인증을 고른다. 시작할 수 없으면 화면에 보일 이유를 돌려준다. */
export function checkoutAuthentication(
  ready: SheetPayment,
  payableAmount: number,
  authentications: PaymentAuthentications | null,
):
  | { authentication: PaymentAuthentication; pgOrderId: string; pgProvider: PgProvider }
  | { error: string } {
  const isUnknownPg = ready.orderStatus === 'PENDING' && !isPgProvider(ready.pgProvider)
  if (isUnknownPg) return { error: '결제사를 확인하지 못했어요. 다시 시도해 주세요.' }
  if (
    ready.orderStatus !== 'PENDING' ||
    !ready.pgOrderId ||
    !isPgProvider(ready.pgProvider) ||
    ready.amount !== payableAmount
  ) {
    return { error: '최신 결제 준비 상태를 다시 확인해 주세요.' }
  }
  const authentication = authenticationFor(authentications, ready.pgProvider)
  if (!authentication)
    return { error: '결제 인증 설정이 준비되지 않았어요. 주문 기한 안에 다시 확인해 주세요.' }
  return { authentication, pgOrderId: ready.pgOrderId, pgProvider: ready.pgProvider }
}
const SHEET_MESSAGE: Record<SheetStatus, string> = {
  PENDING: '결제 인증을 진행해 주세요',
  PROCESSING: '결제 결과를 확인하고 있어요',
  PAID: '결제가 완료되었어요',
  FAILED: '결제가 완료되지 않아 주문이 취소되었어요',
  EXPIRED: '주문 기한이 지났어요',
  CANCELLED: '주문이 취소되었어요',
  REFUNDED: '환불이 완료되었어요',
  PARTIALLY_REFUNDED: '일부 금액이 환불되었어요',
  CANCEL_PENDING: '주문 취소를 처리하고 있어요',
  COMPENSATION_PENDING: '결제 확인이 늦어 자동 취소하고 있어요',
}
const SETTLING: SheetStatus[] = ['CANCEL_PENDING', 'COMPENSATION_PENDING']
export function sheetMessage(payment: SheetPayment): string {
  if (SETTLING.includes(payment.orderStatus)) return SHEET_MESSAGE[payment.orderStatus]
  // 늦은 승인 보상은 주문 상태가 EXPIRED·FAILED로 남는다(계약 compensation 설명).
  const isCompensated =
    ['CANCELLED', 'EXPIRED', 'FAILED'].includes(payment.orderStatus) && payment.compensation
  if (isCompensated) return '결제가 확인되지 않아 자동 취소되었어요'
  if (payment.refundStatus === 'REQUESTED') return '늦은 승인 환불을 기다리고 있어요'
  if (payment.refundStatus === 'UNKNOWN') return '환불 결과를 확인하고 있어요'
  if (payment.refundStatus === 'FAILED') return '늦은 승인 환불 결과를 확인해 주세요'
  const isRefundDone = payment.refundStatus === 'SUCCEEDED' || payment.refundStatus === 'COMPLETED'
  if (isRefundDone) return '늦은 승인 환불이 완료되었어요'
  return SHEET_MESSAGE[payment.orderStatus]
}
/**
 * 결제 확인이 늦어 자동 취소된 주문의 안내. 결제 시도 실패·기한 만료는 주문 목록에 보이지 않으므로, 돈이 오갔을 수 있는 이 경우만 따로 알린다.
 * 자동 취소가 아니면 null.
 */
export function autoCancelNote(p: SheetPayment): string | null {
  if (
    !p.compensation ||
    !['CANCELLED', 'COMPENSATION_PENDING', 'EXPIRED', 'FAILED'].includes(p.orderStatus)
  ) {
    return null
  }
  if (p.compensation.outcome === 'NO_CHARGE') {
    return '결제된 금액은 없어요. 다시 주문하려면 새로 결제해 주세요.'
  }
  if (p.compensation.outcome === 'SUCCEEDED') {
    return '결제된 금액은 취소했어요. 카드사에 따라 반영까지 3~5영업일 걸릴 수 있어요.'
  }
  return '결제된 금액이 있으면 자동으로 취소해요. 카드사에 따라 반영까지 3~5영업일 걸릴 수 있어요.'
}
/** 승인 거절(또는 PG 장애)로 결제 대기에 돌아온 상태. 저장한 인증 결과는 더 쓸 수 없고 새 결제창이 필요하다. */
export const isDeclinedSheet = (p: SheetPayment) =>
  p.orderStatus === 'PENDING' && p.paymentStatus === 'DECLINED'
export function needsSheetRefresh(p: SheetPayment) {
  const isOutcomePending = SETTLING.includes(p.orderStatus) || p.refundStatus === 'UNKNOWN'
  if (isOutcomePending) return true
  const isRefundSettled =
    p.refundStatus === 'SUCCEEDED' || p.refundStatus === 'FAILED' || p.refundStatus === 'COMPLETED'
  if (isRefundSettled) return false
  return (
    p.orderStatus === 'PROCESSING' ||
    p.refundStatus === 'REQUESTED' ||
    ['UNKNOWN', 'APPROVING', 'PENDING'].includes(p.paymentStatus) ||
    (p.orderStatus === 'PENDING' && p.paymentStatus === 'PREPARING')
  )
}
