import { Link } from 'react-router-dom'
import { Thumbnail } from '../../../components/ui'
import type { Product } from '../../../domain/types'
import { formatPrice } from '../../../lib/format'
import { ProductCouponHint } from '../../coupons/ProductCouponHint'
import { displayPrice } from '../liveDeal'
import { DELIVERY_LABEL, dealRemaining, discountRate, unitPriceLabel } from '../productCardInfo'
import { reviewCount, satisfiedPercent } from '../satisfaction'
import { useFreeShippingCopy } from '../useFreeShippingCopy'
import styles from './ProductCard.module.css'

interface ProductCardProps {
  product: Product
  /** 이미 알고 있는 쿠폰 할인 금액(원). 없으면 쿠폰이 있는지만 조회해 배지로 보인다. */
  couponDiscount?: number
}

const count = (n: number) => n.toLocaleString('ko-KR')

/** 상품 카드. 사진, 상품명, 가격 순서는 모든 목록에서 같고, 값이 없는 정보는 그리지 않는다. */
export function ProductCard({ product, couponDiscount }: ProductCardProps) {
  const soldOut = product.status === 'SOLD_OUT'
  const shown = displayPrice(product)
  const rate = discountRate(shown.before, shown.price)
  const unit = product.category === 'FOOD' ? unitPriceLabel(product.netContent, shown.price) : null
  const left = shown.deal && dealRemaining(shown.deal)
  // 무료배송 문구는 A/B 배정을 따른다.
  const { label: freeShipping, observe, onClick } = useFreeShippingCopy(product.id, !!product.freeShipping)
  return (
    <Link ref={observe} onClick={onClick} to={`/products/${product.id}`} className={[styles.card, soldOut && styles.soldOut].filter(Boolean).join(' ')}>
      <Thumbnail src={product.imageUrl} alt={product.name} ratio="1 / 1" className={styles.thumb}>
        {product.packCount && <span className={styles.pack}>{product.packCount}개</span>}
        {soldOut && <span className={styles.dim}>품절</span>}
      </Thumbnail>
      <div className={styles.info}>
        {product.brand && <p className={styles.brand}>{product.brand}</p>}
        <p className={styles.name}>{product.name}</p>
        <div className={styles.prices}>
          {shown.before !== null && <del className={styles.original} aria-label={`할인 전 ${formatPrice(shown.before)}`}>{formatPrice(shown.before)}</del>}
          <p className={styles.price}>{rate && <span className={styles.rate}>{rate}%</span>}{formatPrice(shown.price)}</p>
          {unit && <p className={styles.unit}>{unit}</p>}
        </div>
        <Rating product={product} />
        {/* 쿠폰이 있는지는 배지가 스스로 조회한다. 배지가 하나도 없으면 줄이 접힌다. */}
        <p className={styles.tags}>
          {shown.deal && <span className={styles.accent}>베리특가</span>}
          {left && <span className={styles.accent}>{left}</span>}
          {couponDiscount ? <span className={styles.accent}>쿠폰 {formatPrice(couponDiscount)} 할인</span> : <ProductCouponHint productId={product.id} className={styles.accent} />}
          {product.freeShipping && <span>{freeShipping}</span>}
          {product.delivery && <span>{DELIVERY_LABEL[product.delivery]}</span>}
          {product.freeReturn && <span>무료반품</span>}
          {product.orderingCount != null && <span>주문중 {count(product.orderingCount)}</span>}
          {shown.deal && product.viewingCount != null && <span>구경중 {count(product.viewingCount)}</span>}
        </p>
      </div>
    </Link>
  )
}

/** ★ 93% 만족 | 리뷰 823. 리뷰가 없으면 그리지 않는다. */
function Rating({ product }: { product: Product }) {
  const satisfied = satisfiedPercent(product.satisfaction)
  if (satisfied === null) return null
  return <p className={styles.rating}>
    <svg viewBox="0 0 24 24" className={styles.star} aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" /></svg>
    <span>{satisfied}% 만족</span><span className={styles.reviews}>리뷰 {count(reviewCount(product.satisfaction))}</span>
  </p>
}
