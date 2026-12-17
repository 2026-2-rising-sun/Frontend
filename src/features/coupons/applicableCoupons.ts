import type { CouponsPort, MemberCoupon } from '../../domain/coupons'
import type { OrderItem } from '../../domain/orders'

/** 내 쿠폰 전체. 주문서에서 품목마다 쓸 수 있는 쿠폰을 고를 때 쓴다. */
export async function allMyCoupons(mine: CouponsPort['mine']): Promise<MemberCoupon[]> {
  const coupons: MemberCoupon[] = []
  for (let page = 0; ; page++) {
    const items = await mine(page)
    coupons.push(...items)
    if (items.length < 20) return coupons
  }
}

/** 이 품목에 쓸 수 있는 쿠폰. 쿠폰 한 장은 한 품목에만 쓰므로 다른 품목에 고른 쿠폰은 뺀다. 최종 확인은 서버가 한다. */
export function applicableCoupons(coupons: MemberCoupon[], item: OrderItem, items: OrderItem[], now = Date.now()) {
  return coupons.filter(coupon =>
    // 결제 대기 주문에 이미 쓴 쿠폰은 RESERVED 라서 상태를 보지 않는다.
    coupon.id === item.memberCouponId ||
    (coupon.status === 'AVAILABLE' &&
      Date.parse(coupon.expiresAt) > now &&
      coupon.skuIds.includes(item.skuId) &&
      !items.some(other => other.memberCouponId === coupon.id)),
  )
}
