import type { OrderSheetsPort } from './orderSheets'
import type { ProductCreateInput, ProductCreateResult } from './productRegistration'
import type { RefundsPort } from './refunds'
import type { SellerAnalyticsPort } from './analytics'
import type { CartSelection, CartCheckout, PaymentGroup } from './types'
import type { CouponsPort, SellerCouponsPort } from './coupons'
import type { AuthPort } from './auth'
import type { NotificationsPort } from './notifications'
import type { PromotionsPort } from './promotions'
import type { CouponDropsPort } from './couponDrops'
import type { ExhibitionsPort } from './exhibitions'
import type { SellerLive, SellerProduct, SellerProductListParams, CreateOrderInput, LiveInput, LiveDetail, LiveStatus, LiveSummary, Order, PageParams, Paged, Product, ProductBasicInput, ProductListParams, SaleAction, SaleInfoInput } from './types'
export interface ChatMessage { messageId: string; broadcastId: number; displayName: string; content: string; createdAt: string }
export interface LikeTotal { broadcastId: number; total: number; version: number }
export interface ViewerTotal { broadcastId: number; total: number; measuredAt: string; expiresAfterSeconds: number }
export interface MyLike extends LikeTotal { liked: boolean; stateVersion: number }
export interface CartItem {
  id: string; productId: string; quantity: number; version: number
  skuId?: string | null
  productName?: string | null
  mainImageUrl?: string | null
  saleEnabled?: boolean
  unitPrice?: number | null
  available?: number | null
  skuStatus?: string | null
  purchasable?: boolean
}
export interface ProductsPort {
  list(params?: ProductListParams): Promise<Paged<Product>>
  get(id: string): Promise<Product>
  check(id: string, quantity: number): Promise<{ orderable: boolean; reason: string | null; maxQuantity: number; unitPrice: number }>
}
/** 방송 화면 상호작용 종류. 서버가 기록하는 PROMOTION_CLAIM 은 보낼 수 없다. */
export type InteractionType = 'PRODUCT_IMPRESSION' | 'PRODUCT_DETAIL_CLICK' | 'PRODUCT_BUY_CLICK' | 'PROMOTION_IMPRESSION' | 'PROMOTION_CLICK' | 'PROMOTION_CLOSE'
  // 아래 종류는 productId·promotionId 없이 보낸다. ALERT_* 는 로그인 회원만 서버가 받는다.
  | 'BROADCAST_ENTER' | 'SHARE' | 'ALERT_SUBSCRIBE' | 'ALERT_UNSUBSCRIBE'
export interface InteractionInput { viewerId: string; type: InteractionType; productId?: number; promotionId?: number }
export interface LivesPort {
  list(params?: PageParams & { status?: LiveStatus }): Promise<Paged<LiveSummary>>
  get(id: string): Promise<LiveDetail>
  listProducts(id: string): Promise<Product[]>
  chats(id: string): Promise<ChatMessage[]>
  sendChat(id: string, content: string): Promise<ChatMessage>
  likes(id: string): Promise<LikeTotal>
  myLike(id: string): Promise<MyLike>
  setLike(id: string, liked: boolean, idempotencyKey: string): Promise<MyLike>
  viewerCount(id: string): Promise<ViewerTotal>
  heartbeatViewer(id: string, viewerId: string): Promise<ViewerTotal>
  /** 입장·노출·클릭·닫기·공유·알림 기록. 실패해도 예외 없이 끝나야 하며 화면 이동을 막지 않는다. */
  trackInteraction(id: string, input: InteractionInput): Promise<void>
  eventsUrl(id: string): string
}
export interface OrdersPort {
  checkout(id: string, quantity: number, couponId?: string): Promise<{ productId?: number; productName?: string; available?: number; skuId?: number; unitPrice: number; totalAmount: number; orderable: boolean; reason: string | null; discountAmount?: number; payableAmount?: number; couponId?: string | null }>
  create(input: CreateOrderInput): Promise<Order>
  list(params?: PageParams): Promise<Paged<Order>>
  lookup(number: string): Promise<Order>
  cancel(number: string): Promise<Order>
}
export interface PaymentsPort {
  start(number: string): Promise<{ paymentId: string; status: string }>
  get(number: string, paymentId: string): Promise<{ paymentId: string; status: string }>
}
export interface PaymentGroupsPort {
  active(): Promise<PaymentGroup | null>
  get(number: string): Promise<PaymentGroup>
  start(number: string, key: string): Promise<{ paymentId: string; status: string }>
  payment(number: string, paymentId: string): Promise<{ paymentId: string; status: string }>
  cancel(number: string): Promise<void>
}
export interface CartPort {
  checkout(items: CartSelection[], couponId?: string): Promise<CartCheckout>
  order(input: { items: CartSelection[]; buyerName: string; buyerPhone: string; expectedTotalAmount: number; couponId?: string; idempotencyKey: string }): Promise<PaymentGroup>
  list(): Promise<CartItem[]>
  add(productId: string, quantity: number): Promise<CartItem>
  update(id: string, quantity: number): Promise<CartItem>
  remove(id: string): Promise<void>
}
export interface SellerProductsPort {
  list(params?: SellerProductListParams): Promise<Paged<SellerProduct>>
  get(id: string): Promise<SellerProduct>
  create(input: ProductCreateInput): Promise<ProductCreateResult>
  updateBasicInfo(id: string, input: ProductBasicInput & { version: number }): Promise<SellerProduct>
  setSaleInfo(id: string, input: SaleInfoInput): Promise<SellerProduct>
  changePrice(id: string, price: number): Promise<SellerProduct>
  adjustStock(id: string, delta: number): Promise<SellerProduct>
  changeSaleStatus(id: string, action: SaleAction): Promise<SellerProduct>
}
export interface SellerLivesPort {
  list(params?: PageParams & { status?: LiveStatus }): Promise<Paged<LiveSummary>>
  get(id: string): Promise<SellerLive>
  create(input: LiveInput & { idempotencyKey: string }): Promise<SellerLive>
  update(id: string, input: LiveInput & { version: number }): Promise<SellerLive>
  linkProduct(id: string, productId: string, version: number): Promise<SellerLive>
  unlinkProduct(id: string, linkId: string, version: number): Promise<SellerLive>
  reorderProducts(id: string, linkIds: string[], version: number): Promise<SellerLive>
  start(id: string, version: number): Promise<SellerLive>
  end(id: string): Promise<SellerLive>
}
export interface Api {
  orderSheets: OrderSheetsPort
  auth: AuthPort
  promotions: PromotionsPort
  refunds: RefundsPort
  couponDrops: CouponDropsPort
  exhibitions: ExhibitionsPort
  notifications: NotificationsPort; coupons: CouponsPort; products: ProductsPort; lives: LivesPort; orders: OrdersPort; payments: PaymentsPort; cart: CartPort; paymentGroups: PaymentGroupsPort
  seller: { products: SellerProductsPort; lives: SellerLivesPort; coupons: SellerCouponsPort; analytics: SellerAnalyticsPort }
}
