import { useRef, useState } from 'react'
import { useApi } from '../../app/apiContext'
import { Alert, Button, Checkbox, QuantityStepper } from '../../components/ui'
import { isApiError } from '../../domain/errors'
import { orderItemName, type Order, type OrderItem } from '../../domain/orders'
import type { RefundReceipt } from '../../domain/refunds'
import { useSession } from '../auth/useSession'
import { requestIdentity } from '../commerce/checkoutRecovery'
import { ActionRow } from '../commerce/components/OrderItem'
import styles from './refunds.module.css'

/** 주문 상세의 환불 신청. initial 품목을 신청할 수 있는 수량 전부로 미리 선택한다. 금액은 서버가 접수할 때 정한다. */
export function ItemRefundRequest({ order, initial, onClose, onRejected, onSubmitted }: {
  order: Order
  initial: number
  onClose: () => void
  /** 환불 가능 수량이 달라졌다. 주문을 다시 읽는다. */
  onRejected: () => void
  onSubmitted: (receipt: RefundReceipt) => void
}) {
  const api = useApi()
  const member = useSession()?.memberId
  const options = order.items.filter(item => item.refundableQuantity >= 1)
  const [selected, setSelected] = useState<Record<number, number>>(() => {
    const first = options.find(item => item.orderItemId === initial)
    return first ? { [first.orderItemId]: first.refundableQuantity } : {}
  })
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const inFlight = useRef(false)
  // 주문을 다시 읽어 신청할 수 있는 수량이 줄었으면 그만큼만 남긴다.
  const quantityOf = (item: OrderItem) => Math.min(selected[item.orderItemId] ?? 0, item.refundableQuantity)
  const chosen = options.filter(item => quantityOf(item) > 0)
  const select = (item: OrderItem, quantity: number) => {
    setConfirming(false)
    setSelected(old => ({ ...old, [item.orderItemId]: quantity }))
  }
  async function submit() {
    if (!chosen.length || !member || inFlight.current) return
    inFlight.current = true; setBusy(true); setFailure('')
    const items = chosen.map(item => ({ orderItemId: item.orderItemId, quantity: quantityOf(item) }))
    // 응답을 못 받고 다시 누르면 같은 키로 보내 중복 환불을 막는다. 접수 응답을 받으면 지워 다음 신청은 새 키를 쓴다.
    const identity = requestIdentity(member, `refund:${order.orderNumber}`, items)
    try {
      const receipt = await api.refunds.request(order.orderNumber, items, identity.key)
      identity.clear()
      onSubmitted(receipt)
    } catch (error) {
      setConfirming(false)
      setFailure(error instanceof Error && !(isApiError(error) && error.code === 'NETWORK') ? error.message : '환불 신청 결과를 확인하지 못했어요. 다시 신청해 주세요.')
      if (isApiError(error) && error.code === 'REFUND_NOT_ALLOWED') onRejected()
    } finally {
      inFlight.current = false; setBusy(false)
    }
  }
  return <section id="refund-request" className={styles.card} aria-labelledby="refund-request-heading">
    <div className={styles.heading}>
      <h2 id="refund-request-heading" className="t-h3">환불 신청</h2>
      <Button size="S" variant="secondary" onClick={onClose} disabled={busy}>닫기</Button>
    </div>
    <p className={styles.meta}>결제 후 7일 이내에 신청할 수 있어요.</p>
    {order.items.some(item => item.memberCouponId) && (
      <p className={styles.couponNote}>쿠폰을 쓴 품목의 수량을 모두 환불하면 쿠폰을 돌려드려요.</p>
    )}
    {options.length ? (
      <ul className={styles.targets}>
        {options.map(item => {
          const quantity = quantityOf(item); const name = orderItemName(item)
          return <li key={item.orderItemId} className={styles.option}>
            <Checkbox label={name} checked={quantity > 0} disabled={busy} onChange={event => select(item, event.target.checked ? item.refundableQuantity : 0)} />
            {quantity > 0 && <div className={styles.optionControls} role="group" aria-label={`${name} 환불 수량`}>
              <QuantityStepper value={quantity} min={1} max={item.refundableQuantity} disabled={busy} onChange={value => select(item, value)} />
            </div>}
          </li>
        })}
      </ul>
    ) : <p>지금 환불할 수 있는 상품이 없어요.</p>}
    {failure && <Alert type="warning" title={failure} />}
    {!confirming ? (
      <ActionRow><Button disabled={!chosen.length || busy} onClick={() => setConfirming(true)}>환불 신청</Button></ActionRow>
    ) : (
      <div className={styles.confirm} role="region" aria-label="환불 신청 확인">
        <p>선택한 상품 {chosen.length}개를 환불할까요? 접수한 환불은 되돌릴 수 없어요.</p>
        <ActionRow>
          <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>돌아가기</Button>
          <Button variant="danger" onClick={() => { void submit() }} disabled={busy}>{busy ? '신청하는 중…' : '환불 신청하기'}</Button>
        </ActionRow>
      </div>
    )}
  </section>
}
