import { createOrderSheets } from './orderSheets'
import { createNotifications } from './notifications'
import { createRefunds } from './refunds'
import { createPromotions } from './promotions'
import { createCoupons, createSellerCoupons } from './coupons'
import { createSellerProducts } from './sellerProducts'
import { createSellerAnalytics } from './analytics'
import { ApiError } from '../../domain/errors'
import { createCouponDrops } from './couponDrops'
import { createExhibitions } from './exhibitions'
import type { Api, ChatMessage } from '../../domain/ports'
import type { PaymentGroup, CartCheckout, SellerLive, LiveInput } from '../../domain/types'
import { createHttpAuth } from './auth'
import { product, live, page, order, cartItem, cartItems, type CartProductGroupDto, type CartItemDto, type ProductDto, type LiveDto, type PageDto, type OrderDto } from './mappers'
const id = encodeURIComponent
export function createHttpApi(baseUrl: string, testAccounts = false): Api {
  const { auth, request } = createHttpAuth(baseUrl, testAccounts)
  const publicRequest: typeof request = (path, options) => request(path, { ...options, anonymous: true })
  /**
   * 로그인 상태면 토큰을 붙이되 401 이어도 세션을 지우지 않는다. 토큰 거절(401)·Member 세션 확인 불가(503 → UNKNOWN)·
   * 토큰 갱신 실패처럼 인증 때문에 실패하면 토큰 없이 한 번 더 보낸다. 요청 자체의 문제(검증·없음·상태 충돌)는 다시 보내지 않는다.
   */
  const REQUEST_FAULTS = ['VALIDATION', 'NOT_FOUND', 'CONFLICT', 'INVALID_STATE']
  const optionalAuthRequest: typeof request = async (path, options) => {
    try { return await request(path, { ...options, softAuth: true }) }
    catch (error) { if (error instanceof ApiError && !REQUEST_FAULTS.includes(error.code)) return publicRequest(path, options); throw error }
  }
  type LivePage = { content: LiveDto[]; number: number; size: number; totalElements: number; totalPages: number }
  const livePage = (p: LivePage) => page({ ...p, items: p.content, page: p.number }, live)
  const liveProducts = async (n: string, seller = false) => (await (seller ? request : publicRequest)<ProductDto[]>(`/live/v1/${seller ? 'seller/' : ''}broadcasts/${id(n)}/products`)).map(product)
  const sellerLive = async (n: string): Promise<SellerLive> => {
    const dto = await request<LiveDto>(`/live/v1/seller/broadcasts/${id(n)}`)
    return { ...live(dto), version: dto.version ?? 0, products: await liveProducts(n, true) }
  }
  const liveMutation = async (n: string, suffix: string, options: Parameters<typeof request>[1]) => { await request(`/live/v1/seller/broadcasts/${id(n)}${suffix}`, options); return sellerLive(n) }
  const thumbnailUploads = new WeakMap<File, Promise<string>>()
  const broadcastBody = async ({ thumbnail, ...input }: LiveInput) => {
    if (!thumbnail) return input
    let upload = thumbnailUploads.get(thumbnail)
    if (!upload) {
      const data = new FormData(); data.set('file', thumbnail)
      upload = request<{ thumbnailId: string }>('/live/v1/seller/broadcast-thumbnails', { method: 'POST', body: data }).then(result => result.thumbnailId).catch(error => { thumbnailUploads.delete(thumbnail); throw error })
      thumbnailUploads.set(thumbnail, upload)
    }
    return { ...input, thumbnailId: await upload }
  }
  const getOrder = async (n: string) => order(await request<OrderDto>(`/commercecore/v1/orders/${id(n)}`))
  type GroupDto = Omit<PaymentGroup, 'orders' | 'paymentId' | 'discountAmount' | 'payableAmount' | 'couponId'> & { discountAmount?: number; payableAmount?: number; couponId?: string | null; orders: OrderDto[]; paymentId: number | null }
  const group = (g: GroupDto): PaymentGroup => ({ ...g, discountAmount: g.discountAmount ?? 0, payableAmount: g.payableAmount ?? g.totalAmount, couponId: g.couponId ?? null, orders: g.orders.map(order), paymentId: g.paymentId === null ? null : String(g.paymentId) })
  const selection = (items: { itemId: string; version: number }[]) => items.map(i => ({ itemId: Number(i.itemId), version: i.version }))
  return {
    auth,
    orderSheets: createOrderSheets(request),
    notifications: createNotifications(request),
    coupons: createCoupons(request),
    refunds: createRefunds(request),
    promotions: createPromotions(request, publicRequest),
    couponDrops: createCouponDrops(request, publicRequest),
    exhibitions: createExhibitions(publicRequest),
    products: {
      async list(params) {
        const dto = await publicRequest<{ items: ProductDto[]; nextCursor: string | null; hasNext: boolean }>('/catalog/v1/products', { query: { cursor: params?.cursor, size: params?.size, q: params?.query, category: params?.category, subcategory: params?.subcategory, sort: params?.sort === 'RANKING' ? undefined : params?.sort, freeShipping: params?.freeShipping ? 'true' : undefined, minPrice: params?.minPrice, maxPrice: params?.maxPrice, status: params?.status === 'SELLING' ? 'ON_SALE' : params?.status === 'SOLD_OUT' ? 'SOLD_OUT' : undefined } })
        return { items: dto.items.map(product), nextCursor: dto.nextCursor === null ? null : String(dto.nextCursor), hasNext: dto.hasNext, page: params?.page ?? 0, size: params?.size ?? 12, totalCount: -1 }
      },
      get: async n => product(await publicRequest<ProductDto>(`/catalog/v1/products/${id(n)}`)),
      check: (n, quantity) => publicRequest(`/catalog/v1/products/${id(n)}/purchase-check`, { query: { quantity } }),
    },
    lives: {
      async list(params) {
        const result = livePage(await publicRequest<LivePage>('/live/v1/broadcasts', { query: { page: params?.page, size: params?.size, status: params?.status === 'READY' ? 'PREPARING' : params?.status } }))
        return result
      },
      get: async n => live(await publicRequest<LiveDto>(`/live/v1/broadcasts/${id(n)}`)),
      listProducts: n => liveProducts(n),
      chats: async n => (await publicRequest<ChatMessage[]>(`/live/v1/broadcasts/${id(n)}/chats`)).map(c => ({ ...c, messageId: String(c.messageId) })),
      sendChat: (n, content) => request(`/live/v1/broadcasts/${id(n)}/chats`, { method: 'POST', body: { content } }),
      likes: n => publicRequest(`/live/v1/broadcasts/${id(n)}/likes`),
      myLike: n => request(`/live/v1/broadcasts/${id(n)}/likes/mine`),
      setLike: (n, liked, idempotencyKey) => request(`/live/v1/broadcasts/${id(n)}/likes/mine`, { method: 'PUT', headers: { 'Idempotency-Key': idempotencyKey }, body: { liked } }),
      viewerCount: n => publicRequest(`/live/v1/broadcasts/${id(n)}/viewers`),
      heartbeatViewer: (n, viewerId) => optionalAuthRequest(`/live/v1/broadcasts/${id(n)}/viewers/heartbeat`, { method: 'POST', body: { viewerId } }),
      async trackInteraction(n, input) {
        const path = `/live/v1/broadcasts/${id(n)}/interactions`
        const options = { method: 'POST', body: input, keepalive: true, responseType: 'empty' } as const
        // 지표 수집 실패는 화면과 이동에 영향을 주지 않는다. 토큰 거절(401)일 때만 익명으로 다시 보낸다.
        // 네트워크 오류·503 은 서버가 이미 저장했을 수 있어, 다시 보내면 입장·공유가 두 번 세어진다.
        try { await request(path, { ...options, softAuth: true }) }
        catch (error) { if (error instanceof ApiError && error.code === 'UNAUTHORIZED') await publicRequest(path, options).catch(() => undefined) }
      },
      eventsUrl: n => `${baseUrl.replace(/\/$/, '')}/live/v1/broadcasts/${id(n)}/events`,
    },
    orders: {
      checkout: (n, quantity, couponId) => request('/commercecore/v1/orders/checkout', { query: { productId: n, quantity, couponId } }),
      async create(input) {
        const body = { buyerName: input.ordererName, buyerPhone: input.ordererPhone, expectedTotalAmount: input.expectedUnitPrice * input.quantity, ...(input.couponId && !input.cartItemId ? { couponId: input.couponId } : {}) }
        const path = input.cartItemId ? `/commercecore/v1/cart/items/${id(input.cartItemId)}/orders` : '/commercecore/v1/orders'
        return order(await request<OrderDto>(path, { method: 'POST', headers: { 'X-Idempotency-Key': input.idempotencyKey }, body: input.cartItemId ? body : { ...body, productId: Number(input.productId), quantity: input.quantity } }))
      },
      list: async params => page(await request<PageDto<OrderDto>>('/commercecore/v1/orders', { query: { page: params?.page, size: params?.size } }), order),
      lookup: getOrder,
      async cancel(n) { await request(`/commercecore/v1/orders/${id(n)}/cancel`, { method: 'POST' }); return getOrder(n) },
    },
    payments: {
      start: n => request(`/commercecore/v1/orders/${id(n)}/payments`, { method: 'POST', body: {} }),
      get: (n, p) => request(`/commercecore/v1/orders/${id(n)}/payments/${id(p)}`),
    },
    paymentGroups: {
      active: async () => { const g = await request<GroupDto | undefined>('/commercecore/v1/payment-groups/active'); return g ? group(g) : null },
      get: async n => group(await request<GroupDto>(`/commercecore/v1/payment-groups/${id(n)}`)),
      start: async (n, key) => { const p = await request<{ paymentId: number; status: string }>(`/commercecore/v1/payment-groups/${id(n)}/payments`, { method: 'POST', headers: { 'X-Idempotency-Key': key }, body: {} }); return { ...p, paymentId: String(p.paymentId) } },
      payment: async (n, p) => { const result = await request<{ paymentId: number; status: string }>(`/commercecore/v1/payment-groups/${id(n)}/payments/${id(p)}`); return { ...result, paymentId: String(result.paymentId) } },
      cancel: n => request(`/commercecore/v1/payment-groups/${id(n)}/cancel`, { method: 'POST' }),
    },
    cart: {
      checkout: async (items, couponId) => { const result = await request<CartCheckout>('/commercecore/v1/cart/checkout', { method: 'POST', body: { items: selection(items), ...(couponId ? { couponId } : {}) } }); return { ...result, items: result.items.map(i => ({ ...i, itemId: String(i.itemId), productId: String(i.productId) })) } },
      order: async ({ idempotencyKey, items, ...input }) => group(await request<GroupDto>('/commercecore/v1/cart/orders', { method: 'POST', headers: { 'X-Idempotency-Key': idempotencyKey }, body: { ...input, items: selection(items) } })),
      list: async () => cartItems(await request<(CartProductGroupDto | CartItemDto)[]>('/commercecore/v1/cart/items')),
      add: async (n, quantity) => cartItem(await request('/commercecore/v1/cart/items', { method: 'POST', body: { productId: Number(n), quantity } })),
      update: async (n, quantity) => cartItem(await request(`/commercecore/v1/cart/items/${id(n)}`, { method: 'PATCH', body: { quantity } })),
      remove: n => request(`/commercecore/v1/cart/items/${id(n)}`, { method: 'DELETE' }),
    },
    seller: {
      analytics: createSellerAnalytics(request, baseUrl),
      coupons: createSellerCoupons(request),
      products: createSellerProducts(request),
      lives: {
        list: async params => livePage(await request('/live/v1/seller/broadcasts', { query: { page: params?.page, size: params?.size, status: params?.status === 'READY' ? 'PREPARING' : params?.status } })),
        get: sellerLive,
        async create({ idempotencyKey, ...input }) { const result = await request<LiveDto>('/live/v1/seller/broadcasts', { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: await broadcastBody(input) }); return sellerLive(String(result.id)) },
        update: async (n, { version, ...input }) => liveMutation(n, '', { method: 'PATCH', query: { version }, body: await broadcastBody(input) }),
        linkProduct: (n, p, version) => liveMutation(n, '/products', { method: 'POST', body: { productId: Number(p), expectedVersion: version } }),
        unlinkProduct: (n, p, version) => liveMutation(n, `/products/${id(p)}`, { method: 'DELETE', query: { expectedVersion: version } }),
        reorderProducts: (n, links, version) => liveMutation(n, '/products/order', { method: 'PUT', body: { linkIds: links.map(Number), expectedVersion: version } }),
        start: (n, version) => liveMutation(n, '/start', { method: 'POST', query: { expectedVersion: version } }),
        end: n => liveMutation(n, '/end', { method: 'POST' }),
      },
    },
  }
}
