import { liveEnabled } from '../../app/liveEnabled'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, QuantityStepper, Skeleton, StatusBadge, Thumbnail, productBadge } from '../../components/ui'
import { categoryLabel, type Product, type ProductCategory } from '../../domain/types'
import { isApiError } from '../../domain/errors'
import { useAsync } from '../../hooks/useAsync'
import { formatPrice } from '../../lib/format'
import { ProductCoupons } from '../coupons/ProductCoupons'
import { AlertSubscription } from '../notifications/AlertSubscription'
import { useSession } from '../auth/useSession'
import { ProductOptions } from './components/ProductOptions'
import { findSku, optionGroups } from './productOptions'
import { SatisfactionSummary } from './components/SatisfactionSummary'
import { Stars } from './components/Stars'
import { dealPeriod, displayPrice } from './liveDeal'
import { DELIVERY_LABEL, discountRate } from './productCardInfo'
import { reviewCount, satisfiedPercent, staticStats } from './satisfaction'
import styles from './ProductDetailPage.module.css'
import { trackProductView, trackPurchaseClick } from '../../analytics'

export function ProductDetailPage() {
  const { productId = '' } = useParams()
  return <ProductPage key={productId} productId={productId} />
}

function ProductPage({ productId }: { productId: string }) {
  const api = useApi()
  const product = useAsync(() => api.products.get(productId), [api, productId])
  return <div className={styles.surface}><PageContainer className={styles.page}>
    <Breadcrumb category={product.data?.category ?? null} />
    <AsyncView state={product} skeleton={<div className={styles.layout}><Skeleton height={0} style={{ aspectRatio: '1 / 1', height: 'auto' }} radius={4} /><Skeleton height={320} radius={14} /></div>}>
      {p => <ProductDetail product={p} />}
    </AsyncView>
  </PageContainer></div>
}

function ProductDetail({ product }: { product: Product }) {
  const api = useApi()
  const navigate = useNavigate()
  const session = useSession()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; text: string } | null>(null)
  const [quantity, setQuantity] = useState(1)
  const inFlight = useRef(false)
  const productRef = useRef<HTMLDivElement>(null)
  const actionsRef = useRef<HTMLDivElement>(null)
  // 버전과 SKU 가 없는 이전 Core 상품은 새 주문을 만들 수 없다.
  const skus = product.skus ?? []
  const buyable = product.status === 'SELLING' && product.stock !== null && product.stock > 0 && product.version != null && skus.length > 0
  const viewed = useRef(false)
  // 옵션을 종류마다 하나씩 골라 SKU 가 정해져야 담기와 구매를 할 수 있다.
  const groups = optionGroups(skus, product.price)
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const picked = groups.map(group => chosen[group.type]).filter(Boolean)
  const sku = findSku(skus, chosen)
  // 품절인 옵션은 살 수 없고 재입고 알림을 신청할 수 있다.
  const soldOut = product.status === 'SOLD_OUT'
  const skuSoldOut = !!sku && (soldOut || sku.available === 0)
  const orderable = buyable && !skuSoldOut
  const unitPrice = sku?.price ?? product.price
  const memberId = session?.memberId
  // 장바구니를 읽지 못해도 담기는 허용한다. 이미 담은 SKU 인지는 서버가 다시 확인한다.
  const cart = useAsync(() => memberId ? api.cart.list() : Promise.resolve([]), [api, memberId])
  const inCart = sku && cart.data?.find(item => item.skuId === sku.skuId)
  const cartBusy = busy || cart.loading
  const shown = displayPrice(product)
  const rate = discountRate(shown.before, shown.price)

  // 상세를 받아 화면에 보였을 때 한 번만 기록한다. 개발 모드의 effect 두 번 실행도 막는다.
  useEffect(() => {
    if (viewed.current) return
    viewed.current = true
    trackProductView(product.id)
  }, [product.id])

  // 오류 안내와 글자 크기에 따라 달라지는 모바일 구매 바의 높이만큼 여백을 확보한다.
  useEffect(() => {
    const actions = actionsRef.current
    if (!actions) return
    const observer = new ResizeObserver(() => productRef.current?.style.setProperty('--purchase-bar-height', `${actions.getBoundingClientRect().height}px`))
    observer.observe(actions)
    return () => observer.disconnect()
  }, [])

  /** 장바구니를 바꾸고 다시 읽는다. 실패해도 다른 기기에서 먼저 바꿨을 수 있어 다시 읽는다. */
  async function changeCart(change: () => Promise<void>, success?: string) {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setNotice(null)
    try { await change(); if (success) setNotice({ type: 'success', text: success }) }
    catch (e) {
      const text = isApiError(e) && e.code === 'ALREADY_IN_CART' ? '이미 장바구니에 담은 상품이에요. 담은 수량을 확인해 주세요.'
        : e instanceof Error ? e.message : '장바구니를 바꾸지 못했어요.'
      setNotice({ type: 'danger', text })
    }
    finally { inFlight.current = false; setBusy(false); cart.reload(); window.dispatchEvent(new Event('cart-changed')) }
  }

  function addCart() {
    if (!session) { navigate('/login', { state: { from: `/products/${product.id}` } }); return }
    if (!orderable || !sku) return
    void changeCart(async () => { await api.cart.add(sku.skuId, quantity); trackPurchaseClick(product.id, 'ADD_TO_CART', quantity) }, '장바구니에 담았어요.')
  }

  return <div className={styles.product} ref={productRef}>
    <div className={styles.layout}>
      <Thumbnail src={product.imageUrl} alt={product.name} className={styles.image} />
      <div className={styles.info}>
        {product.status !== 'SELLING' && <StatusBadge status={productBadge(product.status)} />}
        <div className={styles.titleBlock}>
          {product.brand && <p className={styles.brand}>{product.category ? <Link to={`/categories/${product.category.toLowerCase()}?brand=${encodeURIComponent(product.brand)}`}>{product.brand}</Link> : product.brand}</p>}
          <h1 className={styles.name}>{product.name}</h1>
          <ReviewLine product={product} />
          <ActivityLine product={product} deal={shown.deal !== null} />
          <p className={styles.shipping}>배송비 3,000원 · 같은 브랜드 상품끼리 묶음배송</p>
        </div>
        <div className={styles.prices}>
          {shown.before !== null && <del className={styles.original} aria-label={`할인 전 ${formatPrice(shown.before)}`}>{formatPrice(shown.before)}</del>}
          <p className={styles.price}>{rate != null && rate > 0 && <span className={styles.rate}>{rate}%<span className="sr-only"> 할인</span></span>}{formatPrice(shown.price)}</p>
        </div>
        {(rate != null && rate > 0 || shown.deal || product.delivery || product.freeReturn) && <p className={styles.tags}>
          {rate != null && rate > 0 && <span className={styles.accent}>세일</span>}
          {shown.deal && <span className={styles.accent}>베리특가</span>}
          {product.delivery && <span>{DELIVERY_LABEL[product.delivery]}</span>}
          {product.freeReturn && <span>무료반품</span>}
        </p>}
        {shown.deal && <p className={styles.dealInfo}><strong>베리특가 안내</strong><span>{dealPeriod(shown.deal)}</span></p>}
        {liveEnabled && product.featuredLive && <Link to={`/lives/${product.featuredLive.id}`} className={styles.live}><StatusBadge status="live" /><span>{product.featuredLive.title}에서 소개된 상품이에요</span></Link>}
        <ProductCoupons productId={product.id} price={product.price} skuIds={skus.map(item => item.skuId)} />
        {groups.length > 0 && <ProductOptions groups={groups} chosen={chosen} onChange={next => { setChosen(next); setNotice(null) }} disabled={!(buyable || soldOut) || busy} />}
        {sku && skuSoldOut && <AlertSubscription kind="restock" targetId={sku.skuId} productId={product.id} />}
        <div className={styles.actions}>
          <div className={styles.purchaseSummary}>
            <div className={styles.qtyRow}><span>수량</span><QuantityStepper value={quantity} onChange={setQuantity} max={product.stock ?? 1} disabled={!orderable || busy} /></div>
            <div className={styles.totalRow}><span>총 상품 금액</span><strong className="t-price-lg">{formatPrice(unitPrice * quantity)}</strong></div>
          </div>
          {inCart && <div className={styles.cartRow} role="group" aria-label="장바구니에 담은 수량">
            <span>장바구니에 담은 수량</span>
            <QuantityStepper value={inCart.quantity} max={inCart.available} disabled={cartBusy || inCart.status === 'NOT_ORDERABLE' || inCart.available === 0} onChange={next => { void changeCart(() => api.cart.update(inCart.skuId, next)) }} />
            <Button size="S" variant="secondary" disabled={cartBusy} onClick={() => { void changeCart(() => api.cart.remove(inCart.skuId), '장바구니에서 삭제했어요.') }}>삭제</Button>
          </div>}
          {/* 모바일에서는 이 줄만 화면 아래에 고정한다. */}
          <div className={styles.bar} ref={actionsRef}>
            {groups.length > 0 && buyable && !sku && <p className={styles.picked} role="status">{picked.length === groups.length ? '판매하지 않는 옵션 조합이에요. 다른 옵션을 골라 주세요' : '옵션을 선택해 주세요'}</p>}
            {notice && <Alert type={notice.type} title={notice.text} />}
            <div className={styles.buttons}>
              {orderable && !inCart && <Button size="L" variant="secondary" disabled={cartBusy || !sku} onClick={addCart}>{busy ? '담는 중…' : '장바구니 담기'}</Button>}
              {orderable && !sku ? <Button size="L" disabled>바로 구매</Button> : orderable ? <ButtonLink size="L" to={`/checkout?skuId=${sku!.skuId}&productVersion=${product.version}&quantity=${quantity}`} onClick={() => trackPurchaseClick(product.id, 'BUY_NOW', quantity)}>바로 구매</ButtonLink> : <Button size="L" fullWidth disabled>{soldOut || skuSoldOut || product.stock === 0 ? '품절' : '구매할 수 없어요'}</Button>}
            </div>
          </div>
        </div>
      </div>
    </div>
    {product.satisfaction && <SatisfactionSummary satisfaction={product.satisfaction} />}
    <section id="product-description" className={styles.description} aria-labelledby="description-heading"><h2 id="description-heading" className="t-h3">상품 설명</h2><p>{product.description || '등록된 상품 설명이 없어요.'}</p></section>
  </div>
}

/** 제목 아래 별점 줄. 평균 단계만큼 별을 칠한다. 실제 리뷰가 없으면 표시용 통계(staticStats)를 쓴다. 리뷰 수는 누를 수 없다. */
function ReviewLine({ product }: { product: Product }) {
  const s = product.satisfaction
  const total = reviewCount(s)
  const fallback = staticStats(product.id)
  const average = s && total ? (s.veryGood * 4 + s.good * 3 + s.bad * 2 + s.veryBad) / total : fallback.stars
  const satisfied = s && total ? satisfiedPercent(s) : null
  return <p className={styles.reviewLine}>
    <Stars filled={Math.round(average)} tone="gold" />
    {satisfied !== null && <span>{satisfied}% 만족</span>}
    <span>리뷰 {(total || fallback.reviews).toLocaleString('ko-KR')}건</span>
  </p>
}

/** "홈 / 식품" 처럼 상품의 분류를 보여 준다. 누르면 그 목록으로 간다. 미분류나 불러오는 중에는 "상품 상세"로 둔다. */
function Breadcrumb({ category }: { category: ProductCategory | null }) {
  const label = categoryLabel(category)
  const path = category && `/categories/${category.toLowerCase()}`
  return <nav aria-label="현재 위치" className={styles.breadcrumb}>
    <Link to="/">홈</Link><span aria-hidden="true">/</span>
    {label && path ? <Link to={path}>{label}</Link> : <span>상품 상세</span>}
  </nav>
}

/** "2,459개 주문중 | 2,603명 구경중". 실제 구경중 값은 라이브 할인(베리특가) 기간에만 보이고, 값이 없으면 표시용 통계(staticStats)를 쓴다. */
function ActivityLine({ product, deal }: { product: Product; deal: boolean }) {
  const ordering = product.orderingCount, viewing = product.viewingCount == null ? staticStats(product.id).viewing : deal ? product.viewingCount : null
  return <p className={styles.activity}>
    {ordering != null && <span>{ordering.toLocaleString('ko-KR')}개 주문중</span>}
    {viewing != null && <span>{viewing.toLocaleString('ko-KR')}명 구경중</span>}
  </p>
}
