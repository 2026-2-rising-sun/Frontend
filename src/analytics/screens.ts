import { matchPath } from 'react-router-dom'
import type { Entry, Screen } from './tracker'

/**
 * 라우터 경로 패턴으로 화면 이름을 정한다(Backend#478 "화면 이름").
 * 고정 경로를 변수 경로보다 먼저 둔다. `/orders/lookup`이 `/orders/:orderNumber`로 잡히지 않게 하기 위해서다.
 */
const PATTERNS: [string, Screen][] = [
  ['/', 'HOME'],
  ['/products/:productId', 'PRODUCT_DETAIL'],
  ['/cart', 'CART'],
  ['/checkout', 'CHECKOUT'],
  ['/checkout/cart', 'CHECKOUT'],
  ['/order-sheets/:orderNumber', 'CHECKOUT'],
  ['/order-sheets/:orderNumber/payment-return', 'CHECKOUT'],
  ['/orders/lookup', 'OTHER'],
  ['/orders/claims', 'OTHER'],
  ['/orders/:orderNumber', 'ORDER_RESULT'],
  ['/payment-groups/:groupNumber', 'ORDER_RESULT'],
  ['/coupons', 'COUPONS'],
  ['/lives', 'LIVE'],
  ['/lives/:liveId', 'LIVE'],
  // 오특은 오늘 방송 목록이라 LIVE로 본다. 카테고리, 랭킹, 기획전, 세일은 계약에 맞는 화면 이름이 없어 OTHER로 둔다.
  ['/today', 'LIVE'],
  ['/categories/:category', 'OTHER'],
  ['/ranking', 'OTHER'],
  ['/exhibitions', 'OTHER'],
  ['/exhibitions/:exhibitionId', 'OTHER'],
  ['/sale', 'OTHER'],
]

export function screenOf(pathname: string): Screen {
  return PATTERNS.find(([pattern]) => matchPath(pattern, pathname))?.[1] ?? 'OTHER'
}

/** 상품 상세에 어디서 왔는지. 직전 화면이 없으면 주소로 바로 들어온 것이다. */
export function entryOf(previous: Screen | undefined): Entry {
  if (!previous) return 'DIRECT'
  return previous === 'HOME' || previous === 'LIVE' || previous === 'CART' ? previous : 'OTHER'
}
