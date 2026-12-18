import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { AsyncView } from '../../components/AsyncView'
import { CloseIcon } from '../../components/icons'
import { Alert, Button, ButtonLink, Checkbox, QuantityStepper, ResultState, Skeleton, Thumbnail } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import type { CartItem } from '../../domain/ports'
import { formatPrice } from '../../lib/format'
import { cartTotals, groupBySeller, SHIPPING_FEE_PER_SELLER, type CartBundle } from './cartTotals'
import styles from './CartPage.module.css'

const orderable = (item: CartItem) => item.status === 'ORDERABLE'

export function CartPage() {
  const api = useApi()
  const data = useAsync(() => api.cart.list(), [api])
  return <PageContainer><h1 className="t-h1">장바구니</h1>
    <AsyncView state={data} skeleton={<Skeleton height={200} />}>
      {items => <CartContents key={data.updatedAt?.getTime()} initial={items} />}
    </AsyncView>
  </PageContainer>
}

function CartContents({ initial }: { initial: CartItem[] }) {
  const api = useApi()
  const [items, setItems] = useState(initial)
  const [selected, setSelected] = useState<string[]>(initial.filter(orderable).map(item => item.skuId))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)

  async function change(skuId?: string, quantity?: number) {
    if (inFlight.current) return
    if (quantity !== undefined && (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2147483647)) return
    inFlight.current = true; setBusy(true); setError('')
    let mutationError = ''
    try {
      if (skuId !== undefined) {
        try {
          if (quantity === undefined) await api.cart.remove(skuId)
          else await api.cart.update(skuId, quantity)
        } catch (e) { mutationError = e instanceof Error ? e.message : '처리하지 못했어요.' }
      }
      // 실패한 변경도 서버에 반영되었을 수 있으므로, 쓰기를 재시도하지 않고 전체를 조회한다.
      const refreshed = await api.cart.list()
      setItems(refreshed)
      window.dispatchEvent(new Event('cart-changed'))
      setSelected(current => current.filter(id => refreshed.some(item => item.skuId === id && orderable(item))))
      setError(mutationError)
    } catch (e) {
      setError([mutationError, e instanceof Error ? e.message : '장바구니를 확인하지 못했어요.'].filter(Boolean).join(' '))
    } finally { inFlight.current = false; setBusy(false) }
  }

  const selectable = items.filter(orderable)
  const selectedItems = items.filter(item => selected.includes(item.skuId))
  const { productAmount, shippingFee, paymentAmount } = cartTotals(items, selected)
  const select = (skuIds: string[], checked: boolean) => setSelected(current => checked ? [...new Set([...current, ...skuIds])] : current.filter(id => !skuIds.includes(id)))
  const blocked = busy || !!error || !selectedItems.length
  return <>
    {error && <Alert type="danger" title={error}><Button size="S" variant="secondary" onClick={() => { void change() }} disabled={busy}>다시 조회</Button></Alert>}
    {!items.length ? <ResultState type="empty" title="장바구니가 비어 있어요" action={<ButtonLink to="/">쇼핑하러 가기</ButtonLink>} /> : <div className={styles.layout}>
      <div className={styles.list}>
        <div className={styles.listHead}>
          <Checkbox label="전체 선택" checked={selectable.length > 0 && selected.length === selectable.length} disabled={busy || !selectable.length} onChange={e => setSelected(e.target.checked ? selectable.map(item => item.skuId) : [])} />
        </div>
        {groupBySeller(items).map(bundle => <Bundle key={bundle.sellerId} bundle={bundle} busy={busy} selected={selected} select={select} change={change} />)}
      </div>
      <section className={styles.summary} aria-label="장바구니 합계">
        <dl className={styles.amounts} aria-live="polite">
          <div className={styles.detail}><dt>상품 금액</dt><dd>{formatPrice(productAmount)}</dd></div>
          <div className={styles.detail}><dt>배송비</dt><dd>{formatPrice(shippingFee)}</dd></div>
          <div className={styles.total}><dt>결제 예정 금액</dt><dd>{formatPrice(paymentAmount)}</dd></div>
        </dl>
        <ButtonLink size="L" fullWidth to={`/checkout/cart?skuIds=${encodeURIComponent(selectedItems.map(item => item.skuId).join(','))}`} aria-disabled={blocked} onClick={e => { if (blocked) e.preventDefault() }}>{selectedItems.length ? `${selectedItems.length}개 주문하기` : '주문하기'}</ButtonLink>
      </section>
    </div>}
  </>
}

function Bundle({ bundle, busy, selected, select, change }: { bundle: CartBundle; busy: boolean; selected: string[]; select: (skuIds: string[], checked: boolean) => void; change: (skuId?: string, quantity?: number) => Promise<void> }) {
  const selectable = bundle.items.filter(orderable).map(item => item.skuId)
  const chosen = bundle.items.filter(item => selected.includes(item.skuId))
  const label = bundle.brandName ?? '판매자'
  return <section className={styles.bundle} aria-label={`${label} 묶음`}>
    <div className={styles.bundleHead}>
      <Checkbox label={label} aria-label={`${label} 묶음 선택`} checked={selectable.length > 0 && selectable.every(id => selected.includes(id))} disabled={busy || !selectable.length} onChange={e => select(selectable, e.target.checked)} />
      <span className={styles.bundleFee}>소계 {formatPrice(chosen.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0))}{chosen.length > 0 && ` · 배송비 ${formatPrice(SHIPPING_FEE_PER_SELLER)}`}</span>
    </div>
    {bundle.items.map(item => <CartRow key={item.skuId} item={item} busy={busy} selected={selected.includes(item.skuId)} onSelect={checked => select([item.skuId], checked)} change={change} />)}
  </section>
}

/** 주문할 수 없는 이유. 재고가 모자라면 수량을 줄일 수 있고, 판매가 끝난 상품은 삭제만 할 수 있다. */
function unavailableReason(item: CartItem): string | null {
  if (item.status === 'NOT_ORDERABLE') return '지금은 구매할 수 없는 상품이에요.'
  if (item.status === 'OUT_OF_STOCK') return item.available > 0 ? `재고가 ${item.available}개 남았어요. 수량을 줄여 주세요.` : '품절된 상품이에요.'
  return null
}

function CartRow({ item, busy, selected, onSelect, change }: { item: CartItem; busy: boolean; selected: boolean; onSelect: (checked: boolean) => void; change: (skuId?: string, quantity?: number) => Promise<void> }) {
  const name = item.product?.name ?? '조회할 수 없는 상품'
  const reason = unavailableReason(item)
  return <section className={styles.row} aria-label={name}>
    <Checkbox aria-label={`${name} 선택`} checked={selected} disabled={busy || !orderable(item)} onChange={e => onSelect(e.target.checked)} />
    {item.product ? <Link to={`/products/${encodeURIComponent(item.productId)}`} tabIndex={-1} aria-hidden="true"><Thumbnail src={item.product.imageUrl} alt="" className={styles.thumb} /></Link> : <Thumbnail src={null} alt="" className={styles.thumb} />}
    <div className={styles.text}>
      <h2 className={styles.name}>{item.product ? <Link to={`/products/${encodeURIComponent(item.productId)}`}>{name}</Link> : name}</h2>
      {!!item.product?.options.length && <p className={styles.meta}>{item.product.options.map(option => option.value).join(' / ')}</p>}
      {item.quantity > 1 && <p className={styles.meta}>개당 {formatPrice(item.unitPrice)}</p>}
      {reason && <p className={styles.reason}>{reason}</p>}
    </div>
    <div className={styles.quantity}><QuantityStepper value={item.quantity} min={1} max={item.available} onChange={quantity => { void change(item.skuId, quantity) }} disabled={busy || item.status === 'NOT_ORDERABLE' || item.available === 0} /></div>
    <p className={styles.amount} aria-label="상품 금액" aria-live="polite">
      {item.originalPrice != null && item.originalPrice > item.unitPrice && <del className={styles.original}>{formatPrice(item.originalPrice * item.quantity)}</del>}
      {formatPrice(item.unitPrice * item.quantity)}
    </p>
    <button type="button" className={styles.remove} aria-label="삭제" onClick={() => { void change(item.skuId) }} disabled={busy}><CloseIcon size={18} /></button>
  </section>
}
