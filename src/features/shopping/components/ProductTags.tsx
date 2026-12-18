import type { Product } from '../../../domain/types'
import { ProductCouponHint } from '../../coupons/ProductCouponHint'
import { productTags } from '../productCardInfo'

interface ProductTagsProps {
  product: Product
  couponDiscount?: number
  hideViewing?: boolean
  className?: string
  accentClassName?: string
}

/** 상품 카드와 상세가 함께 쓰는 태그 줄. 칩이 하나도 없으면 줄을 그리지 않고, 쿠폰 칩은 스스로 조회한다. 모양은 className 이 정한다. */
export function ProductTags({ product, couponDiscount, hideViewing, className, accentClassName }: ProductTagsProps) {
  return <p className={className}>
    {productTags(product, { couponDiscount, hideViewing }).map(tag => tag.text === null
      ? <ProductCouponHint key={tag.key} productId={product.id} className={accentClassName} />
      : <span key={tag.key} className={tag.accent ? accentClassName : undefined}>{tag.text}</span>)}
  </p>
}
