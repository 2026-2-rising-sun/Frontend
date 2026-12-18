import type { DeliveryType, LiveDeal, NetContent, Product } from '../../domain/types'
import { displayPrice } from './liveDeal'
import { staticStats } from './satisfaction'
import { formatDealTime, formatPrice } from '../../lib/format'

/** 할인율(%). 할인 전 가격이 없거나 같으면 null. */
export function discountRate(before: number | null, price: number) {
  return before && before > price ? Math.round((1 - price / before) * 100) : null
}

/** 라이브 할인 남은 시간. 하루 안이면 "3시간 남음"(1시간 안이면 분), 그보다 길면 "11/17 23:59까지". */
export function dealRemaining(deal: Pick<LiveDeal, 'endsAt'>, now = Date.now()) {
  const left = Date.parse(deal.endsAt) - now
  if (left <= 0) return null
  if (left < 60 * 60 * 1000) return `${Math.max(1, Math.floor(left / 60000))}분 남음`
  if (left < 24 * 60 * 60 * 1000) return `${Math.floor(left / 3600000)}시간 남음`
  return `${formatDealTime(deal.endsAt)}까지`
}

/** 단위가격. g, ml 은 100 단위, 개는 1개 단위로 나눠 "(100g당 757원)"처럼 보인다. 1개짜리 상품은 null. */
export function unitPriceLabel(content: NetContent | null | undefined, price: number) {
  if (!content || content.amount <= 0) return null
  if (content.unit === '개') return content.amount > 1 ? `(1개당 ${Math.round(price / content.amount).toLocaleString('ko-KR')}원)` : null
  return `(100${content.unit}당 ${Math.round(price / content.amount * 100).toLocaleString('ko-KR')}원)`
}

export const DELIVERY_LABEL: Record<DeliveryType, string> = { DAWN: '새벽도착', TODAY: '오늘출발' }

export interface ProductTag { key: string; accent: boolean; text: string | null }

/**
 * 카드와 상세가 함께 쓰는 태그 목록(순서 고정). text 가 null 이면 쿠폰 칩이다(쿠폰 유무는 칩이 스스로 조회한다).
 * 상세는 구경중 숫자를 따로 크게 보여 주므로 hideViewing 으로 그 칩만 뺀다.
 */
export function productTags(product: Product, { couponDiscount, hideViewing = false, now = Date.now() }: { couponDiscount?: number; hideViewing?: boolean; now?: number } = {}): ProductTag[] {
  const shown = displayPrice(product, now)
  const rate = discountRate(shown.before, shown.price)
  const left = shown.deal && dealRemaining(shown.deal, now)
  const count = (n: number) => n.toLocaleString('ko-KR')
  const tags: (ProductTag | false | null | undefined | 0 | '')[] = [
    staticStats(product.id).best && { key: 'best', accent: true, text: 'BEST' },
    rate != null && rate > 0 && { key: 'sale', accent: true, text: '세일' },
    shown.deal && { key: 'deal', accent: true, text: '베리특가' },
    left && { key: 'left', accent: true, text: left },
    { key: 'coupon', accent: true, text: couponDiscount ? `쿠폰 ${formatPrice(couponDiscount)} 할인` : null },
    product.delivery && { key: 'delivery', accent: false, text: DELIVERY_LABEL[product.delivery] },
    product.freeReturn && { key: 'return', accent: false, text: '무료반품' },
    product.orderingCount != null && { key: 'ordering', accent: false, text: `주문중 ${count(product.orderingCount)}` },
    !hideViewing && shown.deal && product.viewingCount != null && { key: 'viewing', accent: false, text: `구경중 ${count(product.viewingCount)}` },
  ]
  return tags.filter((t): t is ProductTag => !!t)
}
