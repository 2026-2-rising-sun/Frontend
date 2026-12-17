import type { OrderSheetsPort } from './orderSheets'
import type { ProductCreateInput, ProductCreateResult } from './productRegistration'
import type { RefundsPort } from './refunds'
import type { CouponsPort, SellerCouponsPort } from './coupons'
import type { AuthPort } from './auth'
import type { NotificationsPort } from './notifications'
import type { PromotionsPort } from './promotions'
import type { CouponDropsPort } from './couponDrops'
import type { ExhibitionsPort } from './exhibitions'
import type { BannersPort } from './banners'
import type { ExperimentsPort } from './experiments'
import type { SellerLive, SkuOption, SellerProduct, SellerProductListParams, LiveInput, LiveDetail, LiveStatus, LiveSummary, Order, PageParams, Paged, Product, ProductBasicInput, ProductListParams, SaleAction, SaleInfoInput } from './types'
export interface ChatMessage { messageId: string; broadcastId: number; displayName: string; content: string; createdAt: string }
export interface LikeTotal { broadcastId: number; total: number; version: number }
export interface ViewerTotal { broadcastId: number; total: number; measuredAt: string; expiresAfterSeconds: number }
export interface MyLike extends LikeTotal { liked: boolean; stateVersion: number }
export interface CartItem {
  skuId: string; productId: string; quantity: number
  unitPrice: number; available: number
  /** 표시용이다. 주문할 수 있는지는 주문서를 만들 때 다시 확인한다. */
  status: 'ORDERABLE' | 'OUT_OF_STOCK' | 'NOT_ORDERABLE'
  /** Catalog 에서 찾지 못한 SKU 면 null */
  product: { version: number; name: string; imageUrl: string | null; options: SkuOption[] } | null
}
export interface ProductsPort {
  list(params?: ProductListParams): Promise<Paged<Product>>
  get(id: string): Promise<Product>
  check(id: string, quantity: number): Promise<{ orderable: boolean; reason: string | null; maxQuantity: number; unitPrice: number }>
}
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
  eventsUrl(id: string): string
}
export interface OrdersPort {
  checkout(id: string, quantity: number, couponId?: string): Promise<{ productId?: number; productName?: string; available?: number; skuId?: number; unitPrice: number; totalAmount: number; orderable: boolean; reason: string | null; discountAmount?: number; payableAmount?: number; couponId?: string | null }>
  list(params?: PageParams): Promise<Paged<Order>>
}
export interface CartPort {
  list(): Promise<CartItem[]>
  /** 이미 담은 SKU 면 ALREADY_IN_CART 로 실패하고 기존 수량을 유지한다. */
  add(skuId: string, quantity: number): Promise<void>
  /** quantity 는 더할 값이 아니라 바꾼 뒤의 수량이다. */
  update(skuId: string, quantity: number): Promise<void>
  remove(skuId: string): Promise<void>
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
  banners: BannersPort
  experiments: ExperimentsPort
  notifications: NotificationsPort
  coupons: CouponsPort
  products: ProductsPort
  lives: LivesPort
  orders: OrdersPort
  cart: CartPort
  seller: { products: SellerProductsPort; lives: SellerLivesPort; coupons: SellerCouponsPort }
}
