import { useApi } from '../../app/apiContext'
import { useAsync } from '../../hooks/useAsync'

/** 주문서에 쓴 내 쿠폰. 주문서에는 couponId만 있어 이름은 내 쿠폰 목록에서 찾는다. 실패하면 undefined(이름 없이 "쿠폰 할인"). */
// shortcut: 내 쿠폰 첫 페이지(20개)에서만 찾는다. 주문서 응답에 쿠폰 이름이 생기면 교체한다.
export function useOrderCoupon(couponId: string | null) {
  const api = useApi()
  const state = useAsync(
    () =>
      couponId
        ? api.coupons.mine().then(
            (list) => list.find((coupon) => coupon.couponId === couponId),
            () => undefined,
          )
        : Promise.resolve(undefined),
    [api, couponId],
  )
  // 환불이 끝나면 쿠폰 상태(USED → AVAILABLE)가 바뀌어 다시 읽는다.
  return { coupon: state.data, reload: state.reload }
}
