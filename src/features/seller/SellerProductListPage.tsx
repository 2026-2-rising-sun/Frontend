import { useSearchParams, Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PagedView } from '../../components/PagedView'
import { Button, ButtonLink, Input, ResultState, Skeleton, StatusBadge, Thumbnail, productBadge } from '../../components/ui'
import type { ProductStatus, SellerProduct } from '../../domain/types'
import { usePaged } from '../../hooks/usePaged'
import { formatPrice } from '../../lib/format'
import styles from './seller.module.css'

const HINT: Record<ProductStatus, string> = {
  READY: '판매를 준비하고 있어요. 잠시 뒤 자동으로 판매가 시작돼요.',
  SELLING: '상품정보와 옵션별 가격·재고를 관리할 수 있어요.',
  SOLD_OUT: '재고를 추가하면 다시 판매할 수 있어요.',
  HIDDEN: '공개 목록에서 제외된 상품이에요.',
}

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
      <p className={styles.eyebrow}>SELLER CENTER</p>
      <div className={styles.pageTitle}>
        <div><h1 className="t-h1">상품 관리</h1><p className={styles.pageDescription}>판매 상태를 확인하고, 필요한 작업을 이어가세요.</p></div>
        <ButtonLink to="/seller/products/new" className={styles.primaryAction}>+ 상품 등록</ButtonLink>
      </div>
    </header>

    <section className={styles.listSection} aria-label="상품 목록">
      <div className={styles.listToolbar}>
        <Input type="search" label="상품 검색" placeholder="상품명 또는 ID로 검색" helper="불러온 목록에서만 찾아요." value={query} onChange={e => search(e.target.value)} className={styles.listSearch} />
        <Button variant="secondary" onClick={products.reload} disabled={products.loading || products.loadingMore}>새로고침</Button>
      </div>
      <p className={styles.resultCount} role="status">{products.loading ? '상품을 불러오고 있어요…' : products.error ? '상품을 불러오지 못했어요.' : `불러온 ${products.items.length}개 중 ${filtered.length}개 표시`}</p>
      <PagedView state={products} skeleton={<Skeleton height={220} radius={14} />} emptyTitle="등록한 상품이 없어요" emptyMessage="첫 상품을 등록하고 판매를 준비해 보세요.">
        {() => filtered.length === 0 ? <ResultState type="empty" title="조건에 맞는 상품이 없어요" message={products.hasNext ? '아직 불러오지 않은 상품이 있어요. 아래 더 보기로 확인해 주세요.' : '검색어를 변경해 보세요.'} action={<Button variant="secondary" onClick={() => search('')}>검색 초기화</Button>} /> : <div className={styles.productList}>
          {filtered.map(p => <article key={p.id} className={styles.productCard}>
            <div className={styles.productIdentity}>
              <Thumbnail src={p.imageUrl} alt="" className={styles.productThumb} />
              <div className={styles.rowText}>
                <span className={styles.rowMeta}>상품 ID {p.id}</span>
                <Link to={`/seller/products/${p.id}`} className={styles.productName}>{p.name}</Link>
              </div>
              <StatusBadge status={productBadge(p.status)} className={styles.productBadge} />
            </div>
            <dl className={styles.productMetrics}>
              <div><dt>판매 가격</dt><dd>{priceText(p)}</dd></div>
              <div><dt>재고</dt><dd>{p.skus.reduce((sum, sku) => sum + sku.available, 0).toLocaleString()}개</dd></div>
            </dl>
            <div className={styles.productFooter}>
              <p>{HINT[p.status]}</p>
              <ButtonLink to={`/seller/products/${p.id}`} size="S" variant={p.status === 'SELLING' ? 'secondary' : 'tonal'} aria-label={`${p.name} 상품 관리`}>상품 관리 →</ButtonLink>
            </div>
          </article>)}
        </div>}
      </PagedView>
      {!products.loading && !products.error && !products.items.length && !products.hasNext && <ButtonLink to="/seller/products/new" className={styles.emptyAction}>첫 상품 등록</ButtonLink>}
    </section>
  </>
}
