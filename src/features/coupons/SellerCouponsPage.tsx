import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { Alert, Button, ButtonLink, Checkbox, Input, ResultState, Skeleton } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { COUPON_SKU_MAX } from '../../domain/coupons'
import { isApiError } from '../../domain/errors'
import { optionText } from '../../domain/orders'
import type { SellerProduct } from '../../domain/types'
import { formatFullDateTime, formatPrice, fromKstInputValue } from '../../lib/format'
import seller from '../seller/seller.module.css'
import styles from './coupons.module.css'
export function SellerCouponsPage() {
  const api = useApi(); const [page, setPage] = useState(0)
  const data = useAsync(() => api.seller.coupons.list(page), [api, page])
  return <div className={styles.stack}><div className={seller.pageTitle}><h1 className="t-h1">쿠폰 관리</h1><ButtonLink to="/seller/coupons/new" className={seller.primaryAction}>쿠폰 만들기</ButtonLink></div><AsyncView state={data} skeleton={<Skeleton height={180} />}>{result => <>{!result.items.length ? <ResultState type="empty" title="등록한 쿠폰이 없어요" /> : <div className={styles.grid}>{result.items.map(c => <article key={c.id} className={styles.card}><h2 className="t-h4">{c.name}</h2><strong>{formatPrice(c.fixedDiscount)} 할인</strong><p>{c.issuedCount.toLocaleString()} / {c.issuanceLimit.toLocaleString()}장 발급</p><p className={styles.muted}>발급 {formatFullDateTime(c.startsAt)} ~ {formatFullDateTime(c.endsAt)}</p><p className={styles.muted}>사용 기한 {formatFullDateTime(c.expiresAt)}</p><ButtonLink variant="secondary" to={`/seller/coupons/${encodeURIComponent(c.id)}`}>상세 보기</ButtonLink></article>)}</div>}{(page > 0 || result.totalElements > result.size) && <div className={styles.actions}><Button variant="secondary" disabled={!page || data.loading} onClick={() => setPage(p => p - 1)}>이전</Button><span>{page + 1} 페이지</span><Button variant="secondary" disabled={data.loading || (page + 1) * result.size >= result.totalElements} onClick={() => setPage(p => p + 1)}>다음</Button></div>}</>}</AsyncView></div>
}
export function SellerCouponDetailPage() {
  const { id = '' } = useParams(); const api = useApi()
  const data = useAsync(() => api.seller.coupons.get(id), [api, id])
  return <div className={styles.stack}><div className={seller.pageHead}><Link to="/seller/coupons" className={seller.back}>← 쿠폰 목록</Link><h1 className="t-h1">쿠폰 상세</h1></div>
    <AsyncView state={data} skeleton={<Skeleton height={300} />}>{c => <article className={styles.card}>
      <h2 className="t-h4">{c.name}</h2><strong>{formatPrice(c.fixedDiscount)} 할인</strong>
      <p>{c.issuedCount.toLocaleString()} / {c.issuanceLimit.toLocaleString()}장 발급</p>
      <p>발급 {formatFullDateTime(c.startsAt)} ~ {formatFullDateTime(c.endsAt)}</p>
      <p>사용 기한 {formatFullDateTime(c.expiresAt)}</p>
      <p>적용 옵션 {c.skuIds.length}개 (옵션 ID {c.skuIds.join(', ')})</p>
    </article>}</AsyncView></div>
}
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
    if (!name.trim() || !Number.isSafeInteger(fixedDiscount) || fixedDiscount < 1 || !Number.isSafeInteger(issuanceLimit) || issuanceLimit < 1 || issuanceLimit > 10000 || !start || !end || !expiry) { setError('쿠폰명·양의 정수 할인액·1~10,000장 수량·기간을 확인해 주세요.'); return }
    if (!skuIds.length || skuIds.length > COUPON_SKU_MAX) { setError(`쿠폰을 적용할 옵션을 1~${COUPON_SKU_MAX}개 골라 주세요.`); return }
    const startsAt = fromKstInputValue(start); const endsAt = fromKstInputValue(end); const expiresAt = fromKstInputValue(expiry)
    if (Date.parse(endsAt) <= Date.parse(startsAt) || Date.parse(endsAt) - Date.parse(startsAt) > 720 * 3600000 || Date.parse(expiresAt) < Date.parse(endsAt)) { setError('발급 기간은 시작 후 최대 720시간이며 사용 기한은 발급 종료 이후여야 해요.'); return }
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
  return <div className={styles.stack}><div className={seller.pageHead}><Link to="/seller/coupons" className={seller.back}>← 쿠폰 목록</Link><h1 className="t-h1">쿠폰 만들기</h1></div>
    <form className={styles.stack} onSubmit={submit}>{error && <Alert type="danger" title="쿠폰 설정을 확인해 주세요">{error}</Alert>}
      <fieldset disabled={busy} aria-label="쿠폰 정보" className={styles.card} style={{ margin: 0 }}><h2 className="t-h4">쿠폰 정보</h2><div className={`${seller.formRow} ${seller.formRow2}`}><Input label="쿠폰명" value={name} onChange={e => setName(e.target.value)} required maxLength={100} /><Input label="정액 할인 금액 (원)" type="number" min={1} step={1} value={discount} onChange={e => setDiscount(e.target.value)} required /><Input label="발급 수량 (장)" type="number" min={1} max={10000} step={1} value={limit} onChange={e => setLimit(e.target.value)} required /><Input label="발급 시작 (한국 시간)" type="datetime-local" value={start} onChange={e => setStart(e.target.value)} required /><Input label="발급 종료 (한국 시간)" type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} required /><Input label="쿠폰 사용 기한 (한국 시간)" type="datetime-local" value={expiry} onChange={e => setExpiry(e.target.value)} required /></div></fieldset>
      <section className={styles.card}><h2 className="t-h4">적용 옵션 {skuIds.length}개</h2><p className={styles.muted}>쿠폰을 적용할 상품과 옵션을 골라 주세요.</p>
        {products.error && <Alert type="warning" title="상품 목록을 확인하지 못했어요"><Button onClick={products.reload}>다시 조회</Button></Alert>}
        {products.data?.items.map(p => <CouponProduct key={p.id} product={p} selected={skuIds} disabled={busy || products.loading} onChange={setSkuIds} />)}
        {!products.loading && !products.error && !products.data?.items.length && <p>등록한 상품이 없어요. 상품 관리에서 먼저 등록해 주세요.</p>}
        {(page > 0 || products.data?.hasNext) && <div className={styles.actions}><Button variant="secondary" disabled={products.loading || !page} onClick={() => setPage(p => p - 1)}>이전 상품</Button><span>{page + 1} 페이지</span><Button variant="secondary" disabled={products.loading || !products.data?.hasNext} onClick={() => setPage(p => p + 1)}>다음 상품</Button></div>}</section>
      <div className={styles.actions}><Button type="submit" disabled={busy}>{busy ? '저장 중…' : '쿠폰 만들기'}</Button><span className={styles.muted}>만든 뒤에는 수정할 수 없어요.</span></div>
    </form></div>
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
