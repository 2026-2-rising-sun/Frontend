import { useApi } from '../../app/apiContext'
import { useAsync } from '../../hooks/useAsync'
import { useCouponClock } from './useCouponClock'

/** 목록에서는 받을 수 있는 상품 쿠폰이 있는지만 알리고, 회원별 보유·적용 상태는 상세에서 확인한다. */
export function ProductCouponHint({ productId, className }: { productId: string; className?: string }) {
  const api = useApi()
  const coupons = useAsync(() => api.coupons.product(productId), [api, productId])
  const now = useCouponClock(coupons.data?.flatMap(c => [c.startsAt, c.endsAt, c.expiresAt]) ?? [])
  if (coupons.loading || coupons.error || !coupons.data?.length) return null
  const available = coupons.data.some(c => !c.soldOut && Date.parse(c.endsAt) > now && Date.parse(c.expiresAt) > now && !(Date.parse(c.startsAt) > now))
  return available ? <span className={className}>쿠폰</span> : null
}
