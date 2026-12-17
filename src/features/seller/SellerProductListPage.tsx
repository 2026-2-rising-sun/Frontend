import { useSearchParams, Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PagedView } from '../../components/PagedView'
import { Button, ButtonLink, Input, ResultState, Skeleton, StatusBadge, Thumbnail, productBadge } from '../../components/ui'
import type { SellerProduct } from '../../domain/types'
import { usePaged } from '../../hooks/usePaged'
import { formatPrice } from '../../lib/format'
import styles from './seller.module.css'

function priceText({ skus }: SellerProduct) {
  const prices = skus.map(sku => sku.price)
  const lowest = Math.min(...prices)
  return formatPrice(lowest) + (Math.max(...prices) > lowest ? '부터' : '')
}

export function SellerProductListPage() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const products = usePaged((page) => api.seller.products.list({ page, size: 20 }), [api])
  const search = (value: string) => setParams(value ? { q: value } : {}, { replace: true })
  const filtered = products.items.filter(p => `${p.name} ${p.id}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))

  return <>
    <header className={styles.pageHead}>
      <div className={styles.pageTitle}>
        <h1 className="t-h1">상품 관리</h1>
        <ButtonLink to="/seller/products/new" className={styles.primaryAction}>상품 등록</ButtonLink>
      </div>
    </header>

    <section className={styles.listSection} aria-label="상품 목록">
      <div className={styles.listToolbar}>
        <Input type="search" label="상품 검색" placeholder="상품명 또는 ID로 검색" value={query} onChange={e => search(e.target.value)} className={styles.listSearch} />
        <Button variant="secondary" onClick={products.reload} disabled={products.loading || products.loadingMore}>새로고침</Button>
      </div>
      <p className={styles.resultCount} role="status">{products.loading ? '상품을 불러오고 있어요…' : products.error ? '상품을 불러오지 못했어요.' : query.trim() ? `검색 결과 ${filtered.length}개` : `전체 ${products.totalCount.toLocaleString()}개`}</p>
      <PagedView state={products} skeleton={<Skeleton height={220} radius={14} />} emptyTitle="등록한 상품이 없어요">
        {() => filtered.length === 0 ? <ResultState type="empty" title="검색 결과가 없어요" message={products.hasNext ? '더 보기를 눌러 이어서 찾아보세요.' : undefined} action={<Button variant="secondary" onClick={() => search('')}>검색 초기화</Button>} /> : <div className={styles.list}>
          {filtered.map(p => <article key={p.id} className={styles.row}>
            <div className={styles.rowMain}>
              <Thumbnail src={p.imageUrl} alt="" className={styles.productThumb} />
              <div className={styles.rowText}>
                <Link to={`/seller/products/${p.id}`} className={styles.productName}>{p.name}</Link>
                <span className={styles.rowMeta}>상품 ID {p.id}</span>
              </div>
            </div>
            <span className={[styles.rowCell, styles.colPrice].join(' ')}>{priceText(p)}</span>
            <span className={[styles.rowCell, styles.colStock].join(' ')}>재고 {p.skus.reduce((sum, sku) => sum + sku.available, 0).toLocaleString()}개</span>
            <span className={styles.colStatus}><StatusBadge status={productBadge(p.status)} /></span>
            <div className={styles.rowActions}><ButtonLink to={`/seller/products/${p.id}`} size="S" variant="secondary" aria-label={`${p.name} 관리`}>관리</ButtonLink></div>
          </article>)}
        </div>}
      </PagedView>
      {!products.loading && !products.error && !products.items.length && !products.hasNext && <ButtonLink to="/seller/products/new" className={styles.emptyAction}>첫 상품 등록</ButtonLink>}
    </section>
  </>
}
