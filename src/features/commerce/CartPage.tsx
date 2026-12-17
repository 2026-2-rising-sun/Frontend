import { useRef, useState } from 'react'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { AsyncView } from '../../components/AsyncView'
import { Alert, Button, ButtonLink, Checkbox, QuantityStepper, ResultState, Skeleton, Thumbnail } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import type { CartItem } from '../../domain/ports'
import { formatPrice } from '../../lib/format'
import styles from './CartPage.module.css'

const orderable = (item: CartItem) => item.status === 'ORDERABLE'

export function CartPage() {
  const api = useApi()
  const data = useAsync(() => api.cart.list(), [api])
  return <PageContainer narrow><h1 className="t-h1">장바구니</h1><p>선택한 상품을 한 번에 결제할 수 있어요.</p>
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
      setSelected(current => current.filter(id => refreshed.some(item => item.skuId === id && orderable(item))))
      setError(mutationError)
    } catch (e) {
      setError([mutationError, e instanceof Error ? e.message : '장바구니를 확인하지 못했어요.'].filter(Boolean).join(' '))
    } finally { inFlight.current = false; setBusy(false) }
  }

  const selectable = items.filter(orderable)
  const selectedItems = items.filter(item => selected.includes(item.skuId))
  const total = selectedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  const blocked = busy || !!error || !selectedItems.length
  return <>
    {error && <Alert type="danger" title="장바구니를 다시 확인해 주세요">{error}<Button variant="secondary" onClick={() => { void change() }} disabled={busy}>다시 조회</Button></Alert>}
    {!items.length ? <ResultState type="empty" title="장바구니가 비어 있어요" /> : <>
      <Checkbox label="전체 선택" checked={selectable.length > 0 && selected.length === selectable.length} disabled={busy || !selectable.length} onChange={e => setSelected(e.target.checked ? selectable.map(item => item.skuId) : [])} />
      {items.map(item => <CartRow key={item.skuId} item={item} busy={busy} selected={selected.includes(item.skuId)} onSelect={checked => setSelected(current => checked ? [...current, item.skuId] : current.filter(id => id !== item.skuId))} change={change} />)}
      <section className={styles.total} aria-label="장바구니 합계" aria-live="polite">
        <span>선택 상품 {selectedItems.length}개 합계</span><strong>{formatPrice(total)}</strong>
        <small>최종 결제 금액은 주문서에서 확인해 주세요.</small>
      </section>
      <ButtonLink to={`/checkout/cart?skuIds=${encodeURIComponent(selectedItems.map(item => item.skuId).join(','))}`} aria-disabled={blocked} onClick={e => { if (blocked) e.preventDefault() }}>선택 상품 주문</ButtonLink>
    </>}
  </>
}

/** 주문할 수 없는 이유. 재고가 모자라면 수량을 줄일 수 있고, 판매가 끝난 상품은 삭제만 할 수 있다. */
function unavailableReason(item: CartItem): string | null {
  if (item.status === 'NOT_ORDERABLE') return '지금은 구매할 수 없는 상품이에요. 삭제만 할 수 있어요.'
  if (item.status === 'OUT_OF_STOCK') return item.available > 0 ? `재고가 ${item.available}개 남았어요. 수량을 줄여 주세요.` : '품절된 상품이에요.'
  return null
}

function CartRow({ item, busy, selected, onSelect, change }: { item: CartItem; busy: boolean; selected: boolean; onSelect: (checked: boolean) => void; change: (skuId?: string, quantity?: number) => Promise<void> }) {
  const name = item.product?.name ?? '조회할 수 없는 상품'
  const reason = unavailableReason(item)
  return <section className={styles.card} aria-label={name}>
    <Checkbox label={`${name} 선택`} checked={selected} disabled={busy || !orderable(item)} onChange={e => onSelect(e.target.checked)} />
    <div className={styles.summary}><Thumbnail src={item.product?.imageUrl ?? null} alt={name} /><div className={styles.details}>
      <h2 className="t-h4">{name}</h2>
      {!!item.product?.options.length && <p>{item.product.options.map(option => option.value).join(' / ')}</p>}
      <p>개당 {formatPrice(item.unitPrice)}</p>
      <p aria-label="상품 금액" aria-live="polite"><strong>{formatPrice(item.unitPrice * item.quantity)}</strong></p>
    </div></div>
    {reason && <p>{reason}</p>}
    <div className={styles.actions}>
      <QuantityStepper value={item.quantity} min={1} max={item.available} onChange={quantity => { void change(item.skuId, quantity) }} disabled={busy || item.status === 'NOT_ORDERABLE' || item.available === 0} />
      <Button variant="secondary" onClick={() => { void change(item.skuId) }} disabled={busy}>삭제</Button>
    </div>
  </section>
}
