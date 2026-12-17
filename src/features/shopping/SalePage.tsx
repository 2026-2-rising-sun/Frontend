import { useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PagedView } from '../../components/PagedView'
import { PageContainer } from '../../components/PageContainer'
import { ButtonLink, Chip } from '../../components/ui'
import type { ProductSort } from '../../domain/types'
import { usePaged } from '../../hooks/usePaged'
import { ProductGrid, ProductGridSkeleton } from './components/ProductGrid'
import { fetchSalePage } from './saleProducts'
import styles from './CategoryPage.module.css'

const SORTS: { value: ProductSort; label: string }[] = [
  { value: 'LATEST', label: '신상품순' },
  { value: 'PRICE_ASC', label: '낮은 가격순' },
  { value: 'PRICE_DESC', label: '높은 가격순' },
]

/** 세일: 지금 쿠폰 할인을 받을 수 있는 판매 중 상품 */
export function SalePage() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const sort = SORTS.find(s => s.value === params.get('sort'))?.value ?? 'LATEST'
  const sale = usePaged((page, cursor) => fetchSalePage(api, sort, page, cursor), [api, sort])

  return <PageContainer>
    <h1 className="t-h1">쿠폰 할인 상품</h1>
    <div className={styles.tabs} role="group" aria-label="정렬 기준">
      {SORTS.map(item => <Chip key={item.value} selected={item.value === sort} onClick={() => setParams(item.value === 'LATEST' ? {} : { sort: item.value })}>{item.label}</Chip>)}
    </div>
    <PagedView infinite state={sale} skeleton={<ProductGridSkeleton />} emptyTitle="지금 할인 중인 상품이 없어요" emptyAction={<ButtonLink variant="secondary" to="/ranking">랭킹 보기</ButtonLink>}>
      {items => <ProductGrid products={items.map(item => item.product)} discountOf={product => items.find(item => item.product.id === product.id)?.discount} />}
    </PagedView>
  </PageContainer>
}
