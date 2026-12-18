import type { OrdersPort } from './orders'
import type { ProductCreateInput, ProductCreateResult } from './productRegistration'
import type { RefundsPort } from './refunds'
import type { CouponsPort, SellerCouponsPort } from './coupons'
import type { SellerMetricsPort } from './sellerMetrics'
import type { AuthPort } from './auth'
import type { NotificationsPort } from './notifications'
import type { PromotionsPort } from './promotions'
import type { ExhibitionsPort } from './exhibitions'
import type { BannersPort } from './banners'
import type { ExperimentsPort } from './experiments'
import type { SellerLive, SkuOption, SellerProduct, LiveInput, LiveDetail, LiveStatus, LiveSummary, PageParams, Paged, Product, ProductBasicInput, ProductListParams } from './types'
export interface ChatMessage { messageId: string; broadcastId: number; displayName: string; content: string; createdAt: string }
export interface LikeTotal { broadcastId: number; total: number; version: number }
export interface ViewerTotal { broadcastId: number; total: number; measuredAt: string; expiresAfterSeconds: number }
export interface MyLike extends LikeTotal { liked: boolean; stateVersion: number }
export interface CartItem {
  skuId: string; productId: string; quantity: number
  unitPrice: number; available: number
  /** 배송비를 판매자별로 묶는 기준. 이전 응답에는 없을 수 있다. */
  sellerId?: string | null
  /** 할인 전 가격과 브랜드명. 없으면 화면에서 숨긴다. */
  originalPrice?: number | null; brandName?: string | null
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
export interface CartPort {
  list(): Promise<CartItem[]>
  /** 이미 담은 SKU 면 ALREADY_IN_CART 로 실패하고 기존 수량을 유지한다. */
  add(skuId: string, quantity: number): Promise<void>
  /** quantity 는 더할 값이 아니라 바꾼 뒤의 수량이다. */
  update(skuId: string, quantity: number): Promise<void>
  remove(skuId: string): Promise<void>
}
export interface SellerProductsPort {
  list(params?: PageParams): Promise<Paged<SellerProduct>>
  get(id: string): Promise<SellerProduct>
  create(input: ProductCreateInput): Promise<ProductCreateResult>
  updateBasicInfo(id: string, input: ProductBasicInput & { version: number }): Promise<void>
  remove(id: string, version: number): Promise<void>
  changePrice(id: string, skuId: string, price: number): Promise<void>
  /** 더하거나 뺄 수량이다. 다시 보내면 두 번 적용되므로 결과를 모를 때 자동으로 재시도하지 않는다. */
  adjustStock(id: string, skuId: string, quantityDelta: number): Promise<void>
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
  auth: AuthPort
  promotions: PromotionsPort
  refunds: RefundsPort
  exhibitions: ExhibitionsPort
  banners: BannersPort
  experiments: ExperimentsPort
  notifications: NotificationsPort
  coupons: CouponsPort
  products: ProductsPort
  lives: LivesPort
  orders: OrdersPort
  cart: CartPort
  seller: { products: SellerProductsPort; lives: SellerLivesPort; coupons: SellerCouponsPort; metrics: SellerMetricsPort }
}
