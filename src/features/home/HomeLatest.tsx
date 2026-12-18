import { useApi } from '../../app/apiContext'
import { Button } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { ProductGrid, ProductGridSkeleton } from '../shopping/components/ProductGrid'
import styles from './HomeSections.module.css'

const SIZE = 5

/** 이 상품 어때요? 최신 상품 5개. 개인화는 없다. 상품이 없으면 구역을 숨긴다. */
export function HomeLatest() {
  const api = useApi()
  const latest = useAsync(async () => (await api.products.list({ status: 'SELLING', sort: 'LATEST', size: SIZE })).items, [api])
  if (latest.data && !latest.data.length) return null
  return <section className={styles.section} aria-labelledby="latest-heading">
    <h2 id="latest-heading" className={styles.title}>이 상품 어때요?</h2>
    {latest.data ? <ProductGrid products={latest.data} />
      : latest.error ? <div className={styles.empty}><p>상품을 불러오지 못했어요.</p><Button variant="secondary" size="S" onClick={latest.reload}>다시 시도</Button></div>
        : <ProductGridSkeleton count={SIZE} />}
  </section>
}
