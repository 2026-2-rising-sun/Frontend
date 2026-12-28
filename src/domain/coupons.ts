/** 쿠폰 하나에 걸 수 있는 SKU 수 */
export const COUPON_SKU_MAX = 100
export interface AvailableCoupon { id: string; name: string; fixedDiscount: number; remaining: number; endsAt: string; expiresAt: string }
export interface MemberCoupon { id: string; couponId: string; name: string; fixedDiscount: number; status: 'AVAILABLE' | 'RESERVED' | 'USED' | 'EXPIRED'; claimedAt: string; expiresAt: string; /** 이 쿠폰을 쓸 수 있는 SKU */ skuIds: string[] }
/** 쿠폰 신청 접수. 발급은 뒤에서 처리하고 접수가 발급을 약속하지는 않는다. ALREADY_REQUESTED는 이미 접수했거나 받은 회원이다. */
export interface CouponClaimReceipt { couponId: string; status: 'ACCEPTED' | 'ALREADY_REQUESTED' }
export interface ProductCoupon { couponId: string; name: string; fixedDiscount: number; startsAt: string; endsAt: string; expiresAt: string; soldOut: boolean }
export interface CouponSettings { name: string; fixedDiscount: number; issuanceLimit: number; startsAt: string; endsAt: string; expiresAt: string; /** 이 쿠폰을 쓸 수 있는 SKU */ skuIds: string[] }
export interface SellerCoupon extends CouponSettings { id: string; issuedCount: number }
export interface CouponsPort {
  available(page?: number): Promise<AvailableCoupon[]>
  mine(page?: number): Promise<MemberCoupon[]>
  /** 보통은 접수만 알리고, 서버가 수량 확인을 못 쓸 때는 이미 받은 쿠폰을 준다. */
  claim(id: string): Promise<CouponClaimReceipt | MemberCoupon>
  product(productId: string): Promise<ProductCoupon[]>
}
export interface SellerCouponsPort {
  list(page?: number): Promise<{ items: SellerCoupon[]; page: number; size: number; totalElements: number }>
  get(id: string): Promise<SellerCoupon>
  create(settings: CouponSettings): Promise<SellerCoupon>
}
export const claimMessage = (result: CouponClaimReceipt | MemberCoupon) =>
  'skuIds' in result ? '쿠폰을 받았어요.'
    : result.status === 'ALREADY_REQUESTED' ? '이미 신청한 쿠폰이에요.'
    : '신청했어요. 발급되면 알림으로 알려드려요.'
export const couponStatusLabel = { AVAILABLE: '사용 가능', RESERVED: '주문에 적용 중', USED: '사용 완료', EXPIRED: '기간 만료' }
