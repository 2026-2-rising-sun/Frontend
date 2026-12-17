import { Skeleton } from '../../../components/ui'
import type { Product } from '../../../domain/types'
import { ProductCard } from './ProductCard'
import styles from './ProductGrid.module.css'

interface ProductGridProps {
  products: Product[]
  /** 순위를 사진 위에 붙인다. */
  ranked?: boolean
  /** 상품별 쿠폰 할인 금액(원) */
  discountOf?: (product: Product) => number | undefined
}

/** 모든 상품 목록이 함께 쓰는 격자: 모바일 2열, 태블릿 3열, 데스크톱 5열 */
export function ProductGrid({ products, ranked, discountOf }: ProductGridProps) {
  const List = ranked ? 'ol' : 'ul'
  return <List className={styles.grid}>
    {products.map((product, index) => <li key={product.id} className={styles.item}>
      {ranked && <span className={styles.rank} aria-label={`${index + 1}위`}>{index + 1}</span>}
      <ProductCard product={product} couponDiscount={discountOf?.(product)} />
    </li>)}
  </List>
}

export function ProductGridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className={styles.grid} aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={styles.skeletonCard}>
          <Skeleton height={0} style={{ aspectRatio: '1 / 1', height: 'auto' }} radius={4} />
          <Skeleton width="80%" />
          <Skeleton width="40%" />
        </div>
      ))}
    </div>
  )
}
