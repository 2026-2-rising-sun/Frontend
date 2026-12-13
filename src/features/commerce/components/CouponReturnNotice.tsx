import { Link } from 'react-router-dom'
import { Alert } from '../../../components/ui'
import { couponReturnNote } from '../orderGroups'
import { useOrderCoupon } from '../useOrderCoupon'

/** 전체 환불된 쿠폰 주문의 쿠폰 안내와 쿠폰함 링크 */
export function CouponReturnNotice({ sheetStatus, couponId }: { sheetStatus: string; couponId: string | null }) {
  const coupon = useOrderCoupon(sheetStatus === 'REFUNDED' ? couponId : null)
  const note = couponReturnNote(sheetStatus, couponId, coupon?.status)
  // 돌아온 것을 확인했을 때만 쿠폰함으로 안내하고, 확인할 수 없으면 규칙 문장만 둔다.
  const returned = coupon?.status === 'AVAILABLE' || coupon?.status === 'EXPIRED'
  return note && <Alert type="info" title={note}>{returned && <Link to="/coupons">쿠폰함 보기</Link>}</Alert>
}

