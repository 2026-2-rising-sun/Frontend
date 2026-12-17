import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { Button } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { ProductGrid, ProductGridSkeleton } from '../shopping/components/ProductGrid'
import { loadRanking } from '../shopping/rankingProducts'
import styles from './HomeSections.module.css'

const SIZE = 10

/** 많이 본 상품 상위 10개. 상품이 없으면 구역을 숨긴다. */
export function HomeRanking() {
  const api = useApi()
  const ranking = useAsync(() => loadRanking(api, undefined, SIZE), [api])
  if (ranking.data && !ranking.data.length) return null
  return <section className={styles.section} aria-labelledby="ranking-heading">
    <div className={styles.head}>
      <h2 id="ranking-heading" className={styles.title}>많이 본 상품</h2>
      <Link to="/ranking" className={styles.more}>더보기</Link>
    </div>
    {ranking.data ? <ProductGrid products={ranking.data} ranked />
      : ranking.error ? <div className={styles.empty}><p>상품을 불러오지 못했어요.</p><Button variant="secondary" size="S" onClick={ranking.reload}>다시 시도</Button></div>
        : <ProductGridSkeleton count={SIZE} />}
  </section>
}
