/**
 * API 오류 계약. HTTP 어댑터는 같은 코드로 오류를 던진다.
 * 화면은 `ApiError.code` 만 보고 분기한다.
 */
export type ApiErrorCode =
  | 'NOT_FOUND'
  | 'UNAUTHORIZED' // 로그인 필요 또는 세션 무효
  | 'FORBIDDEN' // 로그인했지만 역할 권한이 없음
  | 'PRICE_CHANGED' // details.currentUnitPrice 에 현재 가격
  | 'OUT_OF_STOCK'
  | 'NOT_ON_SALE'
  | 'INVALID_STATE' // 허용되지 않는 상태 전이 (주문·상품·방송)
  | 'CONFLICT' // 다른 수정이 먼저 반영됨 — 최신 내용을 확인해야 한다
  | 'VALIDATION'
  | 'ALREADY_IN_CART' // 이미 담은 SKU. 기존 수량은 그대로다
  | 'SERVICE_UNAVAILABLE' // 다른 서비스 장애(503). 잠시 뒤 다시 요청한다
  | 'AMOUNT_CHANGED' // 결제 금액이 바뀜. 주문을 다시 조회해 바뀐 금액을 보여 준다
  | 'PRODUCT_NOT_ORDERABLE' // 주문할 수 없는 상품이 있음
  | 'COUPON_NOT_CLAIMABLE' // 받을 수 없는 쿠폰. 쿠폰 목록을 다시 조회한다
  | 'COUPON_UNAVAILABLE' // 쿠폰을 다시 골라야 한다
  | 'REFUND_NOT_ALLOWED' // 환불 기간·수량이 맞지 않음. 주문을 다시 조회한다
  | 'ORDER_NOT_EDITABLE' // 지금은 바꿀 수 없는 주문. 주문을 다시 조회한다
  | 'NETWORK'
  | 'UNKNOWN'

export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly details?: Record<string, unknown>

  constructor(code: ApiErrorCode, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.details = details
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError
