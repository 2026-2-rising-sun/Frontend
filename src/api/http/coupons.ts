import type { CouponsPort, MemberCoupon, SellerCouponsPort } from '../../domain/coupons'
import type { HttpClient } from './client'
type MemberCouponDto = Omit<MemberCoupon, 'skuIds'> & { skuIds: number[] }
const memberCoupon = (dto: MemberCouponDto): MemberCoupon => ({ ...dto, skuIds: dto.skuIds.map(String) })
export function createCoupons(request: HttpClient): CouponsPort {
  return {
    available: (page = 0) => request('/commercecore/v1/coupons', { query: { page, size: 20 } }),
    mine: async (page = 0) => (await request<MemberCouponDto[]>('/commercecore/v1/me/coupons', { query: { page, size: 20 } })).map(memberCoupon),
    claim: async id => memberCoupon(await request<MemberCouponDto>(`/commercecore/v1/coupons/${encodeURIComponent(id)}/claims`, { method: 'POST' })),
    product: id => request(`/catalog/v1/products/${encodeURIComponent(id)}/coupons`, { anonymous: true }),
  }
}
export function createSellerCoupons(request: HttpClient): SellerCouponsPort {
  return {
    list: (page = 0) => request('/commercecore/v1/seller/coupons', { query: { page, size: 20 } }),
    get: id => request(`/commercecore/v1/seller/coupons/${encodeURIComponent(id)}`),
    create: settings => request('/commercecore/v1/seller/coupons', { method: 'POST', body: settings }),
    update: (id, version, settings) => request(`/commercecore/v1/seller/coupons/${encodeURIComponent(id)}`, { method: 'PATCH', body: { version, settings } }),
  }
}
