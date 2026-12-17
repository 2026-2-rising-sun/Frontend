import type { CartItem } from '../../domain/ports'
import { isProductCategory } from '../../domain/types'
import type { DeliveryType, NetContent, Product, ProductSku, Satisfaction, ProductStatus, SellerProduct, LiveDetail, Paged } from '../../domain/types'
import { ApiError } from '../../domain/errors'
export const states: Record<string, ProductStatus> = { READY: 'READY', ON_SALE: 'SELLING', SOLD_OUT: 'SOLD_OUT', PRIVATE: 'HIDDEN' }
export type ProductDto = { productId: number; name: string | null; description?: string; mainImageUrl: string | null; version?: number | null; skus?: (Omit<ProductSku, 'skuId'> & { skuId: number })[]; salesStatus?: string; status?: string | null; price: number | null; available?: number | null; purchasable?: boolean; linkId?: number; missing?: boolean; category?: string | null; subcategory?: string | null; brandName?: string | null; originalPrice?: number | null; satisfaction?: Satisfaction | null; freeShipping?: boolean; liveDeal?: { broadcastId: number | string; broadcastTitle: string; discount: number; startsAt: string; endsAt: string } | null; orderingCount?: number | null; viewingCount?: number | null; deliveryType?: string | null; freeReturn?: boolean; netContent?: NetContent | null; packCount?: number | null }
export const imageUrl = (url: string | null) => url
export function product(p: ProductDto): Product {
  const status = states[p.salesStatus ?? p.status ?? 'PRIVATE']
  if (!status) throw new ApiError('NETWORK', '상품 판매 정보를 확인하지 못했어요.')
  return { id: String(p.productId), name: p.name ?? '조회할 수 없는 상품', description: p.description ?? '', imageUrl: imageUrl(p.mainImageUrl), price: p.price ?? 0, stock: p.available ?? null, status, purchasable: p.purchasable, linkId: p.linkId === undefined ? undefined : String(p.linkId), missing: p.missing, category: isProductCategory(p.category) ? p.category : null, subcategory: p.subcategory ?? null,
    brand: p.brandName ?? null, originalPrice: p.originalPrice && p.price && p.originalPrice > p.price ? p.originalPrice : null, satisfaction: p.satisfaction ?? null, freeShipping: p.freeShipping ?? false,
    version: p.version ?? null, skus: (p.skus ?? []).map(sku => ({ ...sku, skuId: String(sku.skuId) })),
    liveDeal: p.liveDeal ? { ...p.liveDeal, broadcastId: String(p.liveDeal.broadcastId) } : null, orderingCount: p.orderingCount ?? null, viewingCount: p.viewingCount ?? null,
    delivery: DELIVERY_TYPES.includes(p.deliveryType as DeliveryType) ? p.deliveryType as DeliveryType : null, freeReturn: p.freeReturn ?? false,
    netContent: p.netContent && p.netContent.amount > 0 ? p.netContent : null, packCount: p.packCount && p.packCount > 1 ? p.packCount : null }
}
const DELIVERY_TYPES: readonly DeliveryType[] = ['DAWN', 'TODAY']
export type SellerProductDto = { productId: number; version: number; name: string; description: string; category: string | null; mainImageUrl: string; status: string; skus: (Omit<SellerProduct['skus'][number], 'skuId'> & { skuId: number })[] }
export function sellerProduct(p: SellerProductDto): SellerProduct {
  const status = states[p.status]
  if (!status) throw new ApiError('UNKNOWN', '상품 상태를 확인하지 못했어요.')
  return { id: String(p.productId), version: p.version, name: p.name, description: p.description, category: isProductCategory(p.category) ? p.category : null, imageUrl: imageUrl(p.mainImageUrl), status, skus: p.skus.map(sku => ({ ...sku, skuId: String(sku.skuId) })) }
}
export type LiveDto = { thumbnailUrl?: string | null; thumbnailId?: string | null; hostName?: string; description?: string; id: number; title: string; status: string; scheduledAt: string; startedAt?: string | null; endedAt?: string | null; playbackUrl: string | null; playbackAllowed?: boolean; videoStatus?: LiveDetail['videoStatus']; channelArn?: string; version?: number }
export function live(l: LiveDto): LiveDetail {
  const status = ({ 예정: 'READY', 진행: 'LIVE', 종료: 'ENDED', PREPARING: 'READY', READY: 'READY', LIVE: 'LIVE', ENDED: 'ENDED' } as const)[l.status as 'LIVE']
  if (!status) throw new ApiError('UNKNOWN', '방송 상태를 확인하지 못했어요.')
  return { id: String(l.id), title: l.title, status, scheduledAt: l.scheduledAt, startedAt: l.startedAt ?? null, endedAt: l.endedAt ?? null, thumbnailUrl: l.thumbnailUrl ?? null, thumbnailId: l.thumbnailId ?? null, hostName: l.hostName ?? '', description: l.description ?? '', playbackUrl: l.playbackUrl, playbackAllowed: l.playbackAllowed, videoStatus: status === 'LIVE' ? l.videoStatus ?? null : null, channelArn: l.channelArn }
}
export type PageDto<T> = { items: T[]; page: number; size: number; totalElements: number; totalPages: number }
export const page = <T, R>(p: PageDto<T>, map: (x: T) => R): Paged<R> => ({ items: p.items.map(map), page: p.page, size: p.size, totalCount: p.totalElements, hasNext: p.page + 1 < p.totalPages })
export type CartItemDto = Omit<CartItem, 'skuId' | 'productId'> & { skuId: number; productId: number }
export const cartItem = (item: CartItemDto): CartItem => ({ ...item, skuId: String(item.skuId), productId: String(item.productId) })
