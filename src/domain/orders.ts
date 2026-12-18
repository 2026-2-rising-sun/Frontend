import type { Paged, PageParams, SkuOption } from './types'

// 타입은 Backend contracts/api/commercecore-service.yaml 의 Order 스키마를 따른다.
/** CANCELLED 는 이전 주문에만 있다. */
export type OrderStatus = 'DRAFT' | 'PENDING' | 'PROCESSING' | 'PAID' | 'EXPIRED' | 'CANCELLED'
export interface OrderItem {
  orderItemId: number
  skuId: string
  productId: string
  productVersion: number
  quantity: number
  unitPrice: number
  discountAmount: number
  memberCouponId: string | null
  status: 'PENDING' | 'PAID' | 'CANCELLED' | 'PARTIALLY_REFUNDED' | 'REFUNDED'
  /** 환불이 끝난 수량 */
  refundedQuantity: number
  /** 지금 환불을 신청할 수 있는 수량. 처리 중인 수량은 빠지고 환불 기간이 지나면 0 이다. */
  refundableQuantity: number
  /** Catalog 에서 불러오지 못하면 null */
  product: { name: string; imageUrl: string | null; options: SkuOption[] } | null
}
export interface Order {
  orderNumber: string
  status: OrderStatus
  totalAmount: number
  discountAmount: number
  paymentAmount: number
  /** 판매자별 배송비 합계. paymentAmount 에 이미 포함됐다. 이전 응답에는 없다. */
  shippingFee?: number
  createdAt: string
  /** 결제 대기 기한. 결제하기 전에는 null */
  expiresAt: string | null
  /** 결제 결과를 확인하지 못하고 만료됐다. 실제로 결제됐다면 서버가 환불한다. */
  paymentUnconfirmed: boolean
  items: OrderItem[]
}
export interface OrderItemInput { skuId: string; productVersion: number; quantity: number; memberCouponId?: string | null }
export interface NewOrder {
  /** true 면 결제가 끝났을 때 주문한 SKU 를 장바구니에서 지운다. */
  cartOrder: boolean
  items: OrderItemInput[]
}
export interface PaymentWindow { pgOrderId: string; pgProvider: string; amount: number }
export interface OrderApproval { status: OrderStatus; declineMessage: string | null }
export interface OrdersPort {
  /** 같은 키로 다시 보내면 품목이 달라도 기존 주문을 돌려준다. 새 주문에는 새 키를 쓴다. */
  create(input: NewOrder, key: string): Promise<Order>
  list(params?: PageParams): Promise<Paged<Order>>
  get(number: string): Promise<Order>
  /** 품목 전체를 바꾼다. 결제 대기 주문이면 주문번호가 새로 나오므로 응답의 번호를 쓴다. */
  changeItems(number: string, items: OrderItemInput[]): Promise<Order>
  /** amount 는 고객이 화면에서 확인한 금액이다. paymentWindow 가 null 이면 결제창을 열지 않는다. */
  checkout(number: string, amount: number): Promise<{ status: OrderStatus; paymentWindow: PaymentWindow | null }>
  approve(number: string, input: { paymentKey: string; pgOrderId: string }): Promise<OrderApproval>
}

export const orderPath = (number: string) => `/order-sheets/${encodeURIComponent(number)}`
export const optionText = (options: SkuOption[]) => options.map(option => option.value).join(' / ')
export const orderItemName = (item: OrderItem) => item.product?.name ?? '상품 정보를 불러올 수 없어요'
export const orderItemAmount = (item: OrderItem) => item.unitPrice * item.quantity - item.discountAmount
/** 주문 품목을 그대로 다시 보낼 때 쓴다. */
export const orderItemInput = ({ skuId, productVersion, quantity, memberCouponId }: OrderItem): OrderItemInput =>
  ({ skuId, productVersion, quantity, memberCouponId })

export type PgProvider = 'TOSS' | 'MOCK_2'
export interface AuthenticatedPayment { paymentKey: string; pgOrderId: string; amount: number }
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
const isPgProvider = (value: string): value is PgProvider => value === 'TOSS' || value === 'MOCK_2'
/** 결제하기 응답으로 이번에 열 결제창을 고른다. 시작할 수 없으면 화면에 보일 이유를 돌려준다. */
export function selectAuthentication(
  paymentWindow: PaymentWindow,
  amount: number,
  authentications: PaymentAuthentications | null,
): { authentication: PaymentAuthentication; pgProvider: PgProvider } | { error: string } {
  const { pgProvider } = paymentWindow
  if (!isPgProvider(pgProvider)) return { error: '결제사를 확인하지 못했어요. 다시 시도해 주세요.' }
  if (paymentWindow.amount !== amount) return { error: '결제 금액이 달라졌어요. 금액을 확인하고 다시 결제해 주세요.' }
  const authentication = authentications?.[pgProvider]
  if (!authentication) return { error: '지금은 결제할 수 없어요. 잠시 뒤 다시 시도해 주세요.' }
  return { authentication, pgProvider }
}
