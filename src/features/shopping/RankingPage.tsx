import { useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { PageContainer } from '../../components/PageContainer'
import { Chip } from '../../components/ui'
import { PRODUCT_CATEGORIES, isProductCategory } from '../../domain/types'
import { useAsync } from '../../hooks/useAsync'
import { ProductGrid, ProductGridSkeleton } from './components/ProductGrid'
import { loadRanking } from './rankingProducts'
import styles from './CategoryPage.module.css'

/** 랭킹 화면. 순위 기준은 loadRanking 을 따른다. */
export function RankingPage() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const raw = params.get('category')?.toUpperCase()
  const category = isProductCategory(raw) ? raw : undefined
  const ranking = useAsync(() => loadRanking(api, category), [api, category])
  const select = (value?: string) => setParams(value ? { category: value.toLowerCase() } : {})

  return <PageContainer>
    <h1 className="t-h1">랭킹</h1>
    <div className={styles.tabs} role="group" aria-label="랭킹 카테고리">
      <Chip selected={!category} onClick={() => select()}>전체</Chip>
      {PRODUCT_CATEGORIES.map(item => <Chip key={item.value} selected={category === item.value} onClick={() => select(item.value)}>{item.label}</Chip>)}
    </div>
    <AsyncView state={ranking} skeleton={<ProductGridSkeleton />} isEmpty={items => items.length === 0} emptyTitle="아직 순위에 오른 상품이 없어요">
      {items => <ProductGrid products={items} ranked />}
    </AsyncView>
  </PageContainer>
}
