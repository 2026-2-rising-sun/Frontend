import { useState } from 'react'
import { useApi } from '../../app/apiContext'
import { Button, Skeleton } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { ProductCard } from '../shopping/components/ProductCard'
import { loadRanking } from '../shopping/rankingProducts'
import { ProductPicksDialog } from './ProductPicksDialog'
import styles from './HomePicks.module.css'

const PER_PAGE = 4
const MAX_PAGES = 3

/**
 * 홈의 "요즘 주목 받는 상품". 상품 카드를 한 번에 4개씩 보여 준다.
 * 랭킹 목록(최근 7일 많이 본 상품)으로 채우고 라이브 사용 여부와 상관없이 보인다.
 */
export function HomePicks() {
  const api = useApi()
  const trending = useAsync(() => loadRanking(api, undefined, PER_PAGE * MAX_PAGES), [api])
  const [dialog, setDialog] = useState(false)
  const [page, setPage] = useState(0)
  const products = trending.data ?? []
  const pages = Math.max(1, Math.ceil(products.length / PER_PAGE))
  const current = Math.min(page, pages - 1)
  const shown = products.slice(current * PER_PAGE, current * PER_PAGE + PER_PAGE)

  return <section className={styles.column} aria-labelledby="trending-heading">
    <div className={styles.head}>
      <h2 id="trending-heading" className={styles.title}>요즘 주목 받는 상품</h2>
      <button type="button" className={styles.more} aria-haspopup="dialog" onClick={() => setDialog(true)}>더보기 <span aria-hidden="true">›</span></button>
    </div>
    {!trending.data && !trending.error ? <div className={styles.cards}>{Array.from({ length: PER_PAGE }, (_, i) => <Skeleton key={i} height={280} radius={8} />)}</div>
      : trending.error && !trending.data ? <div className={styles.empty}><p>상품을 불러오지 못했어요.</p><Button variant="secondary" size="S" onClick={trending.reload}>상품 다시 조회</Button></div>
        : !products.length ? <p className={styles.empty}>주목받는 상품이 아직 없어요.</p>
          : <>
            <div className={styles.cards}>{shown.map(product => <ProductCard key={product.id} product={product} />)}</div>
            {pages > 1 && <button type="button" className={styles.next} onClick={() => setPage((current + 1) % pages)}>
              다른 상품 보기 <span className={styles.count}><strong>{current + 1}</strong> | {pages}</span>
            </button>}
          </>}
    {dialog && <ProductPicksDialog title="요즘 주목 받는 상품" onClose={() => setDialog(false)}
      emptyTitle="순위에 올릴 상품이 아직 없어요" emptyMessage="판매 상품이 등록되면 이곳에 보여드려요."
      load={async () => (await loadRanking(api)).map((product, index) => ({ product, tag: String(index + 1), strong: index < 3 }))} />}
  </section>
}
