import type { CouponClaimReceipt, CouponsPort, MemberCoupon, SellerCoupon, SellerCouponsPort } from '../../domain/coupons'
import type { HttpClient } from './client'
type MemberCouponDto = Omit<MemberCoupon, 'skuIds'> & { skuIds: number[] }
const memberCoupon = (dto: MemberCouponDto): MemberCoupon => ({ ...dto, skuIds: dto.skuIds.map(String) })
export function createCoupons(request: HttpClient): CouponsPort {
  return {
    available: (page = 0) => request('/commercecore/v1/coupons', { query: { page, size: 20 } }),
    mine: async (page = 0) => (await request<MemberCouponDto[]>('/commercecore/v1/me/coupons', { query: { page, size: 20 } })).map(memberCoupon),
    claim: async id => {
      const result = await request<CouponClaimReceipt | MemberCouponDto>(`/commercecore/v1/coupons/${encodeURIComponent(id)}/claims`, { method: 'POST' })
      return 'skuIds' in result ? memberCoupon(result) : result
    },
    product: id => request(`/catalog/v1/products/${encodeURIComponent(id)}/coupons`, { anonymous: true }),
  }
}
type SellerCouponDto = Omit<SellerCoupon, 'skuIds'> & { skuIds: number[] }
const sellerCoupon = (dto: SellerCouponDto): SellerCoupon => ({ ...dto, skuIds: dto.skuIds.map(String) })
export function createSellerCoupons(request: HttpClient): SellerCouponsPort {
  return {
    list: async (page = 0) => {
      const result = await request<{ items: SellerCouponDto[]; page: number; size: number; totalElements: number }>('/commercecore/v1/seller/coupons', { query: { page, size: 20 } })
      return { ...result, items: result.items.map(sellerCoupon) }
    },
    get: async id => sellerCoupon(await request<SellerCouponDto>(`/commercecore/v1/seller/coupons/${encodeURIComponent(id)}`)),
    create: async settings => sellerCoupon(await request<SellerCouponDto>('/commercecore/v1/seller/coupons', { method: 'POST', body: { ...settings, skuIds: settings.skuIds.map(Number) } })),
  }
}
