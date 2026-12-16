import { createOrderSheets } from './orderSheets'
import { createNotifications } from './notifications'
import { createRefunds } from './refunds'
import { createPromotions } from './promotions'
import { createCoupons, createSellerCoupons } from './coupons'
import { createSellerProducts } from './sellerProducts'
import { createCouponDrops } from './couponDrops'
import { createExhibitions } from './exhibitions'
import { createBanners } from './banners'
import { createExperiments } from './experiments'
import type { Api, ChatMessage } from '../../domain/ports'
import type { CartCheckout, SellerLive, LiveInput } from '../../domain/types'
import { createHttpAuth } from './auth'
import { startTracking } from '../../analytics'
import {
  product,
  live,
  page,
  order,
  cartItem,
  cartItems,
  type CartProductGroupDto,
  type CartItemDto,
  type ProductDto,
  type LiveDto,
  type PageDto,
  type OrderDto,
} from './mappers'
const id = encodeURIComponent
export function createHttpApi(
  baseUrl: string,
  testAccounts = false,
  options: { tracking?: boolean } = {},
): Api {
  const { auth, request, accessToken } = createHttpAuth(baseUrl, testAccounts)
  if (options.tracking) startTracking(baseUrl, accessToken)
  const publicRequest: typeof request = (path, options) =>
    request(path, { ...options, anonymous: true })
  type LivePage = {
    content: LiveDto[]
    number: number
    size: number
    totalElements: number
    totalPages: number
  }
  const livePage = (p: LivePage) => page({ ...p, items: p.content, page: p.number }, live)
  const liveProducts = async (n: string, seller = false) =>
    (
      await (seller ? request : publicRequest)<ProductDto[]>(
        `/live/v1/${seller ? 'seller/' : ''}broadcasts/${id(n)}/products`,
      )
    ).map(product)
  const sellerLive = async (n: string): Promise<SellerLive> => {
    const dto = await request<LiveDto>(`/live/v1/seller/broadcasts/${id(n)}`)
    return { ...live(dto), version: dto.version ?? 0, products: await liveProducts(n, true) }
  }
  const liveMutation = async (
    n: string,
    suffix: string,
    options: Parameters<typeof request>[1],
  ) => {
    await request(`/live/v1/seller/broadcasts/${id(n)}${suffix}`, options)
    return sellerLive(n)
  }
  const thumbnailUploads = new WeakMap<File, Promise<string>>()
  const broadcastBody = async ({ thumbnail, ...input }: LiveInput) => {
    if (!thumbnail) return input
    let upload = thumbnailUploads.get(thumbnail)
    if (!upload) {
      const data = new FormData()
      data.set('file', thumbnail)
      upload = request<{ thumbnailId: string }>('/live/v1/seller/broadcast-thumbnails', {
        method: 'POST',
        body: data,
      })
        .then((result) => result.thumbnailId)
        .catch((error) => {
          thumbnailUploads.delete(thumbnail)
          throw error
        })
      thumbnailUploads.set(thumbnail, upload)
    }
    return { ...input, thumbnailId: await upload }
  }
  const selection = (items: { itemId: string; version: number }[]) =>
    items.map((i) => ({ itemId: Number(i.itemId), version: i.version }))
  return {
    auth,
    orderSheets: createOrderSheets(request),
    notifications: createNotifications(request),
    coupons: createCoupons(request),
    refunds: createRefunds(request),
    promotions: createPromotions(request, publicRequest),
    couponDrops: createCouponDrops(request, publicRequest),
    exhibitions: createExhibitions(publicRequest),
    banners: createBanners(publicRequest),
    experiments: createExperiments(request),
    products: {
      async list(params) {
        const dto = await publicRequest<{
          items: ProductDto[]
          nextCursor: string | null
          hasNext: boolean
        }>('/catalog/v1/products', {
          query: {
            cursor: params?.cursor,
            size: params?.size,
            q: params?.query,
            category: params?.category,
            subcategory: params?.subcategory,
            sort: params?.sort === 'RANKING' ? undefined : params?.sort,
            freeShipping: params?.freeShipping ? 'true' : undefined,
            minPrice: params?.minPrice,
            maxPrice: params?.maxPrice,
            status:
              params?.status === 'SELLING'
                ? 'ON_SALE'
                : params?.status === 'SOLD_OUT'
                  ? 'SOLD_OUT'
                  : undefined,
          },
        })
        return {
          items: dto.items.map(product),
          nextCursor: dto.nextCursor === null ? null : String(dto.nextCursor),
          hasNext: dto.hasNext,
          page: params?.page ?? 0,
          size: params?.size ?? 12,
          totalCount: -1,
        }
      },
      get: async (n) => product(await publicRequest<ProductDto>(`/catalog/v1/products/${id(n)}`)),
      check: (n, quantity) =>
        publicRequest(`/catalog/v1/products/${id(n)}/purchase-check`, { query: { quantity } }),
    },
    lives: {
      async list(params) {
        const result = livePage(
          await publicRequest<LivePage>('/live/v1/broadcasts', {
            query: {
              page: params?.page,
              size: params?.size,
              status: params?.status === 'READY' ? 'PREPARING' : params?.status,
            },
          }),
        )
        return result
      },
      get: async (n) => live(await publicRequest<LiveDto>(`/live/v1/broadcasts/${id(n)}`)),
      listProducts: (n) => liveProducts(n),
      chats: async (n) =>
        (await publicRequest<ChatMessage[]>(`/live/v1/broadcasts/${id(n)}/chats`)).map((c) => ({
          ...c,
          messageId: String(c.messageId),
        })),
      sendChat: (n, content) =>
        request(`/live/v1/broadcasts/${id(n)}/chats`, { method: 'POST', body: { content } }),
      likes: (n) => publicRequest(`/live/v1/broadcasts/${id(n)}/likes`),
      myLike: (n) => request(`/live/v1/broadcasts/${id(n)}/likes/mine`),
      setLike: (n, liked, idempotencyKey) =>
        request(`/live/v1/broadcasts/${id(n)}/likes/mine`, {
          method: 'PUT',
          headers: { 'Idempotency-Key': idempotencyKey },
          body: { liked },
        }),
      viewerCount: (n) => publicRequest(`/live/v1/broadcasts/${id(n)}/viewers`),
      heartbeatViewer: (n, viewerId) =>
        publicRequest(`/live/v1/broadcasts/${id(n)}/viewers/heartbeat`, {
          method: 'POST',
          body: { viewerId },
        }),
      eventsUrl: (n) => `${baseUrl.replace(/\/$/, '')}/live/v1/broadcasts/${id(n)}/events`,
    },
    orders: {
      checkout: (n, quantity, couponId) =>
        request('/commercecore/v1/orders/checkout', {
          query: { productId: n, quantity, couponId },
        }),
      list: async (params) =>
        page(
          await request<PageDto<OrderDto>>('/commercecore/v1/orders', {
            query: { page: params?.page, size: params?.size },
          }),
          order,
        ),
    },
    cart: {
      checkout: async (items, couponId) => {
        const result = await request<CartCheckout>('/commercecore/v1/cart/checkout', {
          method: 'POST',
          body: { items: selection(items), ...(couponId ? { couponId } : {}) },
        })
        return {
          ...result,
          items: result.items.map((i) => ({
            ...i,
            itemId: String(i.itemId),
            productId: String(i.productId),
          })),
        }
      },
      list: async () =>
        cartItems(
          await request<(CartProductGroupDto | CartItemDto)[]>('/commercecore/v1/cart/items'),
        ),
      add: async (n, quantity) =>
        cartItem(
          await request('/commercecore/v1/cart/items', {
            method: 'POST',
            body: { productId: Number(n), quantity },
          }),
        ),
      update: async (n, quantity) =>
        cartItem(
          await request(`/commercecore/v1/cart/items/${id(n)}`, {
            method: 'PATCH',
            body: { quantity },
          }),
        ),
      remove: (n) => request(`/commercecore/v1/cart/items/${id(n)}`, { method: 'DELETE' }),
    },
    seller: {
      coupons: createSellerCoupons(request),
      products: createSellerProducts(request),
      lives: {
        list: async (params) =>
          livePage(
            await request('/live/v1/seller/broadcasts', {
              query: {
                page: params?.page,
                size: params?.size,
                status: params?.status === 'READY' ? 'PREPARING' : params?.status,
              },
            }),
          ),
        get: sellerLive,
        async create({ idempotencyKey, ...input }) {
          const result = await request<LiveDto>('/live/v1/seller/broadcasts', {
            method: 'POST',
            headers: { 'Idempotency-Key': idempotencyKey },
            body: await broadcastBody(input),
          })
          return sellerLive(String(result.id))
        },
        update: async (n, { version, ...input }) =>
          liveMutation(n, '', {
            method: 'PATCH',
            query: { version },
            body: await broadcastBody(input),
          }),
        linkProduct: (n, p, version) =>
          liveMutation(n, '/products', {
            method: 'POST',
            body: { productId: Number(p), expectedVersion: version },
          }),
        unlinkProduct: (n, p, version) =>
          liveMutation(n, `/products/${id(p)}`, {
            method: 'DELETE',
            query: { expectedVersion: version },
          }),
        reorderProducts: (n, links, version) =>
          liveMutation(n, '/products/order', {
            method: 'PUT',
            body: { linkIds: links.map(Number), expectedVersion: version },
          }),
        start: (n, version) =>
          liveMutation(n, '/start', { method: 'POST', query: { expectedVersion: version } }),
        end: (n) => liveMutation(n, '/end', { method: 'POST' }),
      },
    },
  }
}
