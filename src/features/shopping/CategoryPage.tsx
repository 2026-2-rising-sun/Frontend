import { useParams, useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PagedView } from '../../components/PagedView'
import { PageContainer } from '../../components/PageContainer'
import { PRODUCT_CATEGORIES } from '../../domain/types'
import { usePaged } from '../../hooks/usePaged'
import { NotFoundPage } from '../../app/NotFoundPage'
import { ProductGrid, ProductGridSkeleton } from './components/ProductGrid'
import { FilterTable, SortButton } from './components/ProductListToolbar'
import { CATEGORY_BRANDS } from './brands'
import { hasFilter, readFilter, writeFilter, type ProductFilter } from './productFilter'
import styles from './CategoryPage.module.css'

const PAGE_SIZE = 12

/**
 * 1단계 분류별 공개 상품 목록. 주소는 /categories/beauty 처럼 소문자 분류값을 쓴다.
 * 정렬(기본 랭킹순)과 필터 표(브랜드·혜택·가격·재검색)도 주소에 담는다.
 */
export function CategoryPage() {
  const { category: slug = '' } = useParams()
  const category = PRODUCT_CATEGORIES.find(item => item.value === slug.toUpperCase())
  if (!category) return <NotFoundPage />
  return <CategoryProducts key={category.value} value={category.value} label={category.label} />
}

function CategoryProducts({ value, label }: { value: (typeof PRODUCT_CATEGORIES)[number]['value']; label: string }) {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const brands = CATEGORY_BRANDS[value]
  const read = readFilter(params)
  // 이 분류에 없는 브랜드가 주소에 있으면 무시한다('전체' 상태).
  const filter = read.brand && !brands.includes(read.brand) ? { ...read, brand: undefined } : read
  const update = (next: ProductFilter) => setParams(writeFilter(params, next), { replace: true })
  const filtered = hasFilter(filter)
  const products = usePaged((page, cursor) => api.products.list({ cursor, page, size: PAGE_SIZE, category: value, sort: filter.sort, minPrice: filter.minPrice, maxPrice: filter.maxPrice, brand: filter.brand, onSale: filter.onSale || undefined, deliveryType: filter.today ? 'TODAY' : undefined, query: filter.keyword }),
    [api, value, filter.sort, filter.minPrice, filter.maxPrice, filter.brand, filter.onSale, filter.today, filter.keyword])
  return <PageContainer>
    <section className={styles.section} aria-labelledby="category-heading">
      <div className={styles.head}>
        <h1 id="category-heading" className="t-h1">{label}</h1>
        <SortButton sort={filter.sort} onChange={sort => update({ ...filter, sort })} />
      </div>
      <FilterTable filter={filter} brands={brands} onChange={update} />
      <PagedView infinite state={products} skeleton={<ProductGridSkeleton />}
        emptyTitle={filtered ? '조건에 맞는 상품이 없어요' : `${label} 상품이 아직 없어요`}
        emptyMessage={filtered ? '필터를 바꿔 보세요.' : undefined}>
        {items => <ProductGrid products={items} />}
      </PagedView>
    </section>
  </PageContainer>
}
