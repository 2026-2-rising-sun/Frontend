import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { Alert, Button, ButtonLink, Checkbox, Input, ResultState, Skeleton } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { COUPON_SKU_MAX, type SellerCoupon } from '../../domain/coupons'
import { isApiError } from '../../domain/errors'
import { optionText } from '../../domain/orders'
import type { SellerProduct } from '../../domain/types'
import { formatFullDateTime, formatPrice, fromKstInputValue } from '../../lib/format'
import { SellerSection } from '../seller/components/SellerSection'
import seller from '../seller/seller.module.css'
import table from '../seller/table.module.css'
import styles from './coupons.module.css'
export function SellerCouponsPage() {
  const api = useApi(); const [page, setPage] = useState(0)
  const data = useAsync(() => api.seller.coupons.list(page), [api, page])
  return <>
    <div className={seller.pageTitle}><h1 className="t-h1">쿠폰 관리</h1><ButtonLink to="/seller/coupons/new" className={seller.primaryAction}>쿠폰 만들기</ButtonLink></div>
    <AsyncView state={data} skeleton={<Skeleton height={180} />}>{result => <>
      {!result.items.length ? <ResultState type="empty" title="등록한 쿠폰이 없어요" /> : <table className={table.table}>
        <thead><tr><th>이름</th><th className={table.number}>할인</th><th className={table.number}>발급/수량</th><th>발급 기간</th><th>사용 기한</th><th>상태</th></tr></thead>
        <tbody>{result.items.map(c => <tr key={c.id}>
          <th scope="row"><Link to={`/seller/coupons/${encodeURIComponent(c.id)}`} className={table.name}>{c.name}</Link></th>
          <td data-label="할인" className={table.number}>{formatPrice(c.fixedDiscount)}</td>
          <td data-label="발급/수량" className={table.number}>{issued(c)}</td>
          <td data-label="발급 기간">{formatFullDateTime(c.startsAt)} ~ {formatFullDateTime(c.endsAt)}</td>
          <td data-label="사용 기한">{formatFullDateTime(c.expiresAt)}</td>
          <td data-label="상태">{issueStatus(c)}</td>
        </tr>)}</tbody>
      </table>}
      {(page > 0 || result.totalElements > result.size) && <div className={styles.pages}><Button variant="secondary" size="S" disabled={!page || data.loading} onClick={() => setPage(p => p - 1)}>이전</Button><span>{page + 1}</span><Button variant="secondary" size="S" disabled={data.loading || (page + 1) * result.size >= result.totalElements} onClick={() => setPage(p => p + 1)}>다음</Button></div>}
    </>}</AsyncView>
  </>
}
const issued = (c: SellerCoupon) => `${c.issuedCount.toLocaleString()}/${c.issuanceLimit.toLocaleString()}장`
function issueStatus(c: SellerCoupon) {
  const now = Date.now()
  if (now < Date.parse(c.startsAt)) return '발급 예정'
  if (now >= Date.parse(c.endsAt)) return '발급 종료'
  return c.issuedCount >= c.issuanceLimit ? '수량 소진' : '발급 중'
}
export function SellerCouponDetailPage() {
  const { id = '' } = useParams(); const api = useApi()
  const data = useAsync(() => api.seller.coupons.get(id), [api, id])
  return <>
    <div className={seller.pageHead}><Link to="/seller/coupons" className={seller.back}><span aria-hidden="true">← </span>쿠폰 목록</Link><h1 className="t-h1">쿠폰 상세</h1></div>
    <AsyncView state={data} skeleton={<Skeleton height={300} />}>{c => <>
      <SellerSection title="쿠폰 정보"><dl className={styles.facts}>
        <div><dt>이름</dt><dd>{c.name}</dd></div>
        <div><dt>할인 금액</dt><dd>{formatPrice(c.fixedDiscount)}</dd></div>
        <div><dt>발급/수량</dt><dd>{issued(c)}</dd></div>
        <div><dt>상태</dt><dd>{issueStatus(c)}</dd></div>
        <div><dt>발급 기간</dt><dd>{formatFullDateTime(c.startsAt)} ~ {formatFullDateTime(c.endsAt)}</dd></div>
        <div><dt>사용 기한</dt><dd>{formatFullDateTime(c.expiresAt)}</dd></div>
      </dl></SellerSection>
      <SellerSection title={`적용 옵션 ${c.skuIds.length}개`}><CouponTargets skuIds={c.skuIds} /></SellerSection>
    </>}</AsyncView>
  </>
}
/** 쿠폰은 옵션 번호만 알려 주므로 본인 상품 목록에서 이름을 찾는다. 삭제한 상품은 목록에 없다. */
function CouponTargets({ skuIds }: { skuIds: string[] }) {
  const api = useApi()
  const key = skuIds.join(',')
  const targets = useAsync(async () => {
    const left = new Set(key.split(','))
    const found: { id: string; name: string; options: string }[] = []
    for (let page = 0; left.size; page++) {
      const { items, hasNext } = await api.seller.products.list({ page, size: 100 })
      for (const product of items) {
        const skus = product.skus.filter(sku => left.delete(sku.skuId))
        if (skus.length) found.push({ id: product.id, name: product.name, options: skus.map(sku => optionText(sku.options) || '기본 옵션').join(', ') })
      }
      if (!hasNext) break
    }
    return { found, missing: left.size }
  }, [api, key])
  return <AsyncView state={targets} skeleton={<Skeleton height={80} />}>{({ found, missing }) => <>
    {found.length > 0 && <table className={table.table}>
      <thead><tr><th>상품명</th><th>옵션</th></tr></thead>
      <tbody>{found.map(product => <tr key={product.id}><th scope="row"><Link to={`/seller/products/${product.id}`} className={table.name}>{product.name}</Link></th><td data-label="옵션">{product.options}</td></tr>)}</tbody>
    </table>}
    {missing > 0 && <p className={styles.muted}>상품 목록에 없는 옵션 {missing}개</p>}
  </>}</AsyncView>
}
/** 날짜 칸은 연도를 여섯 자리까지 받는데, 그런 값은 ISO 시각으로 바꾸지 못한다. 연도를 네 자리로 막는다. */
const DATE_MAX = '9999-12-31T23:59'
export function SellerCouponCreatePage() {
  const api = useApi(); const navigate = useNavigate()
  const [name, setName] = useState(''); const [discount, setDiscount] = useState(''); const [limit, setLimit] = useState('')
  const [start, setStart] = useState(''); const [end, setEnd] = useState(''); const [expiry, setExpiry] = useState('')
  const [skuIds, setSkuIds] = useState<string[]>([]); const [page, setPage] = useState(0)
  const products = useAsync(() => api.seller.products.list({ page, size: 20 }), [api, page])
  const [busy, setBusy] = useState(false); const inFlight = useRef(false); const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault(); if (inFlight.current) return; setError('')
    const fixedDiscount = Number(discount); const issuanceLimit = Number(limit)
    if (!name.trim() || !Number.isSafeInteger(fixedDiscount) || fixedDiscount < 1 || !Number.isSafeInteger(issuanceLimit) || issuanceLimit < 1 || issuanceLimit > 10000 || !start || !end || !expiry) { setError('쿠폰명, 할인 금액, 발급 수량(1~10,000장), 기간을 확인해 주세요.'); return }
    if (!skuIds.length || skuIds.length > COUPON_SKU_MAX) { setError(`쿠폰을 적용할 옵션을 1~${COUPON_SKU_MAX}개 골라 주세요.`); return }
    const startsAt = fromKstInputValue(start); const endsAt = fromKstInputValue(end); const expiresAt = fromKstInputValue(expiry)
    if (Date.parse(endsAt) <= Date.parse(startsAt) || Date.parse(endsAt) - Date.parse(startsAt) > 720 * 3600000 || Date.parse(expiresAt) < Date.parse(endsAt)) { setError('발급 기간은 최대 30일이고, 사용 기한은 발급 종료 이후여야 해요.'); return }
    inFlight.current = true; setBusy(true)
    try {
      const created = await api.seller.coupons.create({ name: name.trim(), fixedDiscount, issuanceLimit, startsAt, endsAt, expiresAt, skuIds })
      navigate(`/seller/coupons/${encodeURIComponent(created.id)}`, { replace: true })
    } catch (e) {
      // 응답을 잃었으면 이미 만들어졌을 수 있다.
      const unsure = !isApiError(e) || e.code === 'NETWORK' || e.code === 'UNKNOWN'
      setError(unsure ? '저장됐는지 확인하지 못했어요. 쿠폰 목록을 먼저 확인해 주세요.' : e.message)
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <form className={styles.form} onSubmit={submit}>
    <div className={seller.pageHead}>
      <Link to="/seller/coupons" className={seller.back}><span aria-hidden="true">← </span>쿠폰 목록</Link>
      <div className={seller.pageTitle}><h1 className="t-h1">쿠폰 만들기</h1><Button type="submit" className={seller.primaryAction} disabled={busy}>{busy ? '저장 중…' : '쿠폰 만들기'}</Button></div>
      <p className={styles.muted}>등록한 쿠폰은 수정할 수 없어요.</p>
    </div>
    {error && <Alert type="danger" title={error} />}
    <SellerSection title="쿠폰 정보">
      <div className={styles.fields}>
        <Input label="쿠폰명" value={name} onChange={e => setName(e.target.value)} required maxLength={100} disabled={busy} />
        <Input label="할인 금액(원)" inputMode="numeric" value={discount} onChange={e => setDiscount(e.target.value)} required disabled={busy} />
        <Input label="발급 수량(장)" inputMode="numeric" value={limit} onChange={e => setLimit(e.target.value)} required disabled={busy} />
        <Input label="발급 시작" type="datetime-local" max={DATE_MAX} value={start} onChange={e => setStart(e.target.value)} required disabled={busy} />
        <Input label="발급 종료" type="datetime-local" max={DATE_MAX} value={end} onChange={e => setEnd(e.target.value)} required disabled={busy} />
        <Input label="사용 기한" type="datetime-local" max={DATE_MAX} value={expiry} onChange={e => setExpiry(e.target.value)} required disabled={busy} />
      </div>
    </SellerSection>
    <SellerSection title={`적용 옵션 ${skuIds.length}개`}>
      {products.error && <Alert type="warning" title="상품 목록을 불러오지 못했어요"><Button size="S" variant="secondary" onClick={products.reload}>다시 시도</Button></Alert>}
      {!!products.data?.items.length && <div className={styles.targets}>{products.data.items.map(p => <CouponProduct key={p.id} product={p} selected={skuIds} disabled={busy || products.loading} onChange={setSkuIds} />)}</div>}
      {!products.loading && !products.error && !products.data?.items.length && <p className={styles.muted}>등록한 상품이 없어요.</p>}
      {(page > 0 || products.data?.hasNext) && <div className={styles.pages}><Button variant="secondary" size="S" disabled={products.loading || !page} onClick={() => setPage(p => p - 1)}>이전 상품</Button><span>{page + 1}</span><Button variant="secondary" size="S" disabled={products.loading || !products.data?.hasNext} onClick={() => setPage(p => p + 1)}>다음 상품</Button></div>}
    </SellerSection>
  </form>
}
/** 상품 하나와 그 옵션들. 옵션이 하나뿐이면 상품만 고른다. */
function CouponProduct({ product, selected, disabled, onChange }: { product: SellerProduct; selected: string[]; disabled: boolean; onChange: (update: (skuIds: string[]) => string[]) => void }) {
  const ids = product.skus.map(sku => sku.skuId)
  const picked = ids.some(id => selected.includes(id))
  const registering = product.status === 'READY' // Core 에 아직 없는 SKU 라 쿠폰을 걸 수 없다.
  return <div className={styles.target}>
    <Checkbox label={registering ? `${product.name} (판매 준비 중)` : product.name} checked={picked} disabled={disabled || registering} onChange={e => { const { checked } = e.target; onChange(all => [...all.filter(id => !ids.includes(id)), ...(checked ? ids : [])]) }} />
    {picked && product.skus.length > 1 && <div className={styles.options} role="group" aria-label={`${product.name} 옵션`}>
      {product.skus.map(sku => <Checkbox key={sku.skuId} label={optionText(sku.options)} checked={selected.includes(sku.skuId)} disabled={disabled} onChange={e => { const { checked } = e.target; onChange(all => checked ? [...all, sku.skuId] : all.filter(id => id !== sku.skuId)) }} />)}
    </div>}
  </div>
}
