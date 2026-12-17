import { useSearchParams, Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PagedView } from '../../components/PagedView'
import { Button, ButtonLink, Input, ResultState, Skeleton, StatusBadge, Thumbnail, productBadge } from '../../components/ui'
import type { SellerProduct } from '../../domain/types'
import { usePaged } from '../../hooks/usePaged'
import { formatPrice } from '../../lib/format'
import styles from './seller.module.css'
import table from './table.module.css'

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
  const filtered = products.items.filter(p => p.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))

  return <>
    <header className={styles.pageHead}>
      <div className={styles.pageTitle}>
        <h1 className="t-h1">상품 관리</h1>
        <ButtonLink to="/seller/products/new" className={styles.primaryAction}>상품 등록</ButtonLink>
      </div>
    </header>

    <section className={styles.listSection} aria-label="상품 목록">
      <div className={styles.listToolbar}>
        <Input type="search" label="상품 검색" placeholder="상품명 검색" value={query} onChange={e => search(e.target.value)} className={styles.listSearch} />
        <Button variant="secondary" onClick={products.reload} disabled={products.loading || products.loadingMore}>새로고침</Button>
      </div>
      <p className={styles.resultCount} role="status">{products.loading ? '상품을 불러오고 있어요…' : products.error ? '상품을 불러오지 못했어요.' : query.trim() ? `검색 결과 ${filtered.length}개` : `전체 ${products.totalCount.toLocaleString()}개`}</p>
      <PagedView state={products} skeleton={<Skeleton height={220} radius={14} />} emptyTitle="등록한 상품이 없어요" emptyAction={<ButtonLink to="/seller/products/new">첫 상품 등록</ButtonLink>}>
        {() => filtered.length === 0 ? <ResultState type="empty" title="검색 결과가 없어요" message={products.hasNext ? '더 보기를 눌러 이어서 찾아보세요.' : undefined} action={<Button variant="secondary" onClick={() => search('')}>검색 초기화</Button>} /> : <table className={`${table.table} ${table.withPhoto}`}>
          <thead><tr><th>사진</th><th>상품명</th><th>상태</th><th className={table.number}>가격</th><th className={table.number}>재고</th><th className={table.action}>관리</th></tr></thead>
          <tbody>{filtered.map(p => <tr key={p.id}>
            <td className={table.photo}><Thumbnail src={p.imageUrl} alt="" className={table.thumb} /></td>
            <th scope="row"><Link to={`/seller/products/${p.id}`} className={table.name}>{p.name}</Link></th>
            <td data-label="상태"><StatusBadge status={productBadge(p.status)} /></td>
            <td data-label="가격" className={table.number}>{priceText(p)}</td>
            <td data-label="재고" className={table.number}>{p.skus.reduce((sum, sku) => sum + sku.available, 0).toLocaleString()}개</td>
            <td className={table.action}><ButtonLink to={`/seller/products/${p.id}`} size="S" variant="secondary" aria-label={`${p.name} 관리`}>관리</ButtonLink></td>
          </tr>)}</tbody>
        </table>}
      </PagedView>
    </section>
  </>
}
