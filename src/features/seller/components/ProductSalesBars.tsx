import { ResultState } from '../../../components/ui'
import type { ProductSales } from '../../../domain/sellerMetrics'
import { formatPrice } from '../../../lib/format'
import { SellerSection } from './SellerSection'
import styles from './ProductSalesBars.module.css'

const SHOWN = 5

/** 옵션을 합친 상품별 매출 상위. 순위 API가 주는 매출 상위 옵션만 합친다. 옵션별 수량과 환불은 아래 순위 표에서 본다. */
export function ProductSalesBars({ products }: { products: ProductSales[] }) {
  const top = products.slice(0, SHOWN)
  const max = Math.max(1, ...top.map(product => product.salesAmount))
  return <SellerSection title="상품별 매출" description="매출 상위 옵션을 상품별로 합쳤어요.">
    {!top.length ? <ResultState type="empty" title="판매 내역이 없어요" /> : <ul className={styles.bars}>{top.map(product => <li key={product.productId}>
      <span className={styles.name}>{product.productName}</span>
      <span className={styles.amount}>{formatPrice(product.salesAmount)}</span>
      <span className={styles.bar} aria-hidden="true" style={{ width: `${Math.max(0, product.salesAmount) / max * 100}%` }} />
    </li>)}</ul>}
  </SellerSection>
}
