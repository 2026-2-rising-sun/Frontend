import type { CartItem } from '../../domain/ports'
import { isProductCategory } from '../../domain/types'
import type {
  DeliveryType,
  NetContent,
  Product,
  ProductOptionGroup,
  Satisfaction,
  SellerProduct,
  SellerProductStatus,
  LiveDetail,
  Order,
  Paged,
} from '../../domain/types'
import { ApiError } from '../../domain/errors'
export const states: Record<string, SellerProductStatus> = {
  NOT_REGISTERED: 'DRAFT',
  UNKNOWN: 'UNKNOWN',
  READY: 'READY',
  ON_SALE: 'SELLING',
  SOLD_OUT: 'SOLD_OUT',
  PRIVATE: 'HIDDEN',
}
export type ProductDto = {
  productId: number
  name: string | null
  description?: string
  mainImageUrl: string | null
  version?: number
  salesStatus?: string
  status?: string | null
  price: number | null
  available?: number | null
  purchasable?: boolean
  linkId?: number
  missing?: boolean
  category?: string | null
  subcategory?: string | null
  brandName?: string | null
  originalPrice?: number | null
  satisfaction?: Satisfaction | null
  freeShipping?: boolean
  options?: ProductOptionGroup[] | null
  liveDeal?: {
    broadcastId: number | string
    broadcastTitle: string
    discount: number
    startsAt: string
    endsAt: string
  } | null
  orderingCount?: number | null
  viewingCount?: number | null
  deliveryType?: string | null
  freeReturn?: boolean
  netContent?: NetContent | null
  packCount?: number | null
}
export const imageUrl = (url: string | null) => url
export function product(p: ProductDto): Product {
  const status = states[p.salesStatus ?? p.status ?? 'PRIVATE']
  if (!status || status === 'DRAFT' || status === 'UNKNOWN')
    throw new ApiError('NETWORK', '상품 판매 정보를 확인하지 못했어요.')
  return {
    id: String(p.productId),
    name: p.name ?? '조회할 수 없는 상품',
    description: p.description ?? '',
    imageUrl: imageUrl(p.mainImageUrl),
    price: p.price ?? 0,
    stock: p.available ?? null,
    status,
    purchasable: p.purchasable,
    linkId: p.linkId === undefined ? undefined : String(p.linkId),
    missing: p.missing,
    category: isProductCategory(p.category) ? p.category : null,
    subcategory: p.subcategory ?? null,
    brand: p.brandName ?? null,
    originalPrice: p.originalPrice && p.price && p.originalPrice > p.price ? p.originalPrice : null,
    satisfaction: p.satisfaction ?? null,
    freeShipping: p.freeShipping ?? false,
    options: (p.options ?? []).filter((group) => group.values?.length),
    liveDeal: p.liveDeal ? { ...p.liveDeal, broadcastId: String(p.liveDeal.broadcastId) } : null,
    orderingCount: p.orderingCount ?? null,
    viewingCount: p.viewingCount ?? null,
    delivery: DELIVERY_TYPES.includes(p.deliveryType as DeliveryType)
      ? (p.deliveryType as DeliveryType)
      : null,
    freeReturn: p.freeReturn ?? false,
    netContent: p.netContent && p.netContent.amount > 0 ? p.netContent : null,
    packCount: p.packCount && p.packCount > 1 ? p.packCount : null,
  }
}
const DELIVERY_TYPES: readonly DeliveryType[] = ['DAWN', 'TODAY']
export function sellerProduct(p: ProductDto, salesId: string | null = null): SellerProduct {
  const status = states[p.salesStatus ?? 'NOT_REGISTERED']
  if (!status)
    throw new ApiError('NETWORK', '판매 정보를 조회하지 못했어요. 잠시 후 다시 시도해 주세요.')
  return {
    id: String(p.productId),
    name: p.name ?? '',
    description: p.description ?? '',
    imageUrl: imageUrl(p.mainImageUrl),
    hasImage: !!p.mainImageUrl,
    version: p.version ?? 0,
    status,
    price: p.price,
    stock: p.available ?? null,
    salesId,
  }
}
export type LiveDto = {
  thumbnailUrl?: string | null
  thumbnailId?: string | null
  hostName?: string
  description?: string
  id: number
  title: string
  status: string
  scheduledAt: string
  startedAt?: string | null
  endedAt?: string | null
  playbackUrl: string | null
  playbackAllowed?: boolean
  videoStatus?: LiveDetail['videoStatus']
  channelArn?: string
  version?: number
}
export function live(l: LiveDto): LiveDetail {
  const status = (
    {
      예정: 'READY',
      진행: 'LIVE',
      종료: 'ENDED',
      PREPARING: 'READY',
      READY: 'READY',
      LIVE: 'LIVE',
      ENDED: 'ENDED',
    } as const
  )[l.status as 'LIVE']
  if (!status) throw new ApiError('UNKNOWN', '방송 상태를 확인하지 못했어요.')
  return {
    id: String(l.id),
    title: l.title,
    status,
    scheduledAt: l.scheduledAt,
    startedAt: l.startedAt ?? null,
    endedAt: l.endedAt ?? null,
    thumbnailUrl: l.thumbnailUrl ?? null,
    thumbnailId: l.thumbnailId ?? null,
    hostName: l.hostName ?? '',
    description: l.description ?? '',
    playbackUrl: l.playbackUrl,
    playbackAllowed: l.playbackAllowed,
    videoStatus: status === 'LIVE' ? (l.videoStatus ?? null) : null,
    channelArn: l.channelArn,
  }
}
export type PageDto<T> = {
  items: T[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}
export const page = <T, R>(p: PageDto<T>, map: (x: T) => R): Paged<R> => ({
  items: p.items.map(map),
  page: p.page,
  size: p.size,
  totalCount: p.totalElements,
  hasNext: p.page + 1 < p.totalPages,
})
export type OrderDto = {
  orderNumber: string
  groupNumber?: string | null
  productName: string
  unitPrice: number
  quantity: number
  totalAmount: number
  discountAmount?: number
  payableAmount?: number
  createdAt: string
  expiresAt: string | null
  status: string
}
export function order(o: OrderDto): Order {
  const status = (
    {
      PENDING_PAYMENT: 'UNPAID',
      PAYMENT_CONFIRMING: 'CONFIRMING',
      PAID: 'PAID',
      FAILED: 'FAILED',
      CANCELLED: 'CANCELED',
      EXPIRED: 'CANCELED',
      REFUNDED: 'REFUNDED',
      CANCEL_PENDING: 'CANCEL_PENDING',
      COMPENSATION_PENDING: 'COMPENSATION_PENDING',
      PARTIALLY_REFUNDED: 'PARTIALLY_REFUNDED',
    } as const
  )[o.status as 'PAID']
  if (!status) throw new ApiError('UNKNOWN', '주문 상태를 확인하지 못했어요.')
  return {
    orderNumber: o.orderNumber,
    groupNumber: o.groupNumber,
    status,
    productName: o.productName,
    unitPrice: o.unitPrice,
    quantity: o.quantity,
    totalPrice: o.totalAmount,
    discountAmount: o.discountAmount ?? 0,
    payableAmount: o.payableAmount ?? o.totalAmount,
    orderedAt: o.createdAt,
    expiresAt: o.expiresAt,
  }
}

export type CartItemDto = Omit<CartItem, 'id' | 'productId' | 'skuId'> & {
  id: number | string
  productId: number | string
  skuId?: number | string | null
}
export type CartProductGroupDto = {
  productId: number | string
  productName: string | null
  mainImageUrl: string | null
  saleEnabled: boolean
  items: Omit<CartItemDto, 'productId'>[]
}
export function cartItem(c: CartItemDto): CartItem {
  const { skuId, ...item } = c
  return {
    ...item,
    id: String(c.id),
    productId: String(c.productId),
    ...(skuId === undefined ? {} : { skuId: skuId === null ? null : String(skuId) }),
  }
}
export function cartItems(groups: (CartProductGroupDto | CartItemDto)[]): CartItem[] {
  // 구 계약 fixture도 지원하되, 그룹의 상품 ID를 항목 ID로 사용하지 않는다.
  return groups.flatMap((group) =>
    'items' in group
      ? group.items.map((item) =>
          cartItem({
            ...item,
            productId: group.productId,
            productName: group.productName,
            mainImageUrl: group.mainImageUrl,
            saleEnabled: group.saleEnabled,
          }),
        )
      : [cartItem(group)],
  )
}
