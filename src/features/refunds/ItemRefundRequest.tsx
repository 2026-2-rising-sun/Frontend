import { useRef, useState } from 'react'
import { useApi } from '../../app/apiContext'
import { Alert, Button, Checkbox, QuantityStepper } from '../../components/ui'
import type { Refund, RefundableTarget } from '../../domain/refunds'
import { formatPrice } from '../../lib/format'
import { useSession } from '../auth/useSession'
import { requestIdentity } from '../commerce/checkoutRecovery'
import { ActionRow } from '../commerce/components/OrderItem'
import { couponRefundNote, isFullRefund, refundEstimate } from '../commerce/orderGroups'
import styles from './refunds.module.css'

const maxOf = (target: RefundableTarget) => target.refundableQuantity ?? target.quantity

/**
 * 주문 상세의 환불 요청 펼침. 상품 선택 환불·전체 환불을 하나로 합쳐 "상품·수량 선택 → 예상 환불 금액 → 환불 요청" 한 흐름으로 둔다.
 * initial: 상품행의 "환불 요청"으로 열면 그 상품(orderId)을 남은 수량 전부로 미리 선택한다.
 */
export function ItemRefundRequest({
  groupNumber,
  targets,
  history,
  initial,
  disabled,
  hasCoupon,
  onClose,
  onSubmitted,
}: {
  groupNumber: string
  targets: RefundableTarget[]
  history: Refund[]
  initial: string | null
  disabled: boolean
  /** 쿠폰 할인을 받은 주문이면 쿠폰 환불 규칙을 안내한다. */
  hasCoupon: boolean
  onClose: () => void
  onSubmitted: (refund: Refund) => void
}) {
  const api = useApi()
  const session = useSession()
  const options = targets.filter((target) => target.refundable && maxOf(target) > 0)
  const [selected, setSelected] = useState<Record<string, number>>(() => {
    const first = options.find((target) => target.orderId === initial)
    return first ? { [first.orderId]: maxOf(first) } : {}
  })
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const inFlight = useRef(false)
  const chosen = options.filter((target) => selected[target.orderId])
  const couponNote = chosen.length
    ? couponRefundNote(hasCoupon, isFullRefund(targets, selected))
    : null
  const amount = chosen.reduce(
    (sum, target) => sum + refundEstimate(target, selected[target.orderId]),
    0,
  )
  const select = (target: RefundableTarget, quantity: number | null) => {
    setConfirming(false)
    setSelected((old) => {
      const next = { ...old }
      if (quantity) next[target.orderId] = quantity
      else delete next[target.orderId]
      return next
    })
  }
  async function submit() {
    if (!chosen.length || !session || inFlight.current || disabled) return
    inFlight.current = true
    setBusy(true)
    setFailure('')
    const items = chosen
      .map((target) => ({ orderId: target.orderId, quantity: selected[target.orderId] }))
      .sort((a, b) => a.orderId.localeCompare(b.orderId))
    // 응답을 못 받고 다시 누르면 같은 키로 보내 중복 환불을 막는다.
    // 이전 환불 id를 넣어 같은 상품·수량을 다시 환불할 때는 새 키가 된다.
    const previousRefunds = history.map((refund) => refund.id).sort()
    const identity = requestIdentity(session.memberId, `item-refund:${groupNumber}`, {
      items,
      previousRefunds,
    })
    try {
      onSubmitted(await api.refunds.requestItems(groupNumber, items, identity.key))
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '환불 요청 결과를 확인하지 못했어요.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  return (
    <section id="refund-request" className={styles.card} aria-labelledby="refund-request-heading">
      <div className={styles.heading}>
        <h2 id="refund-request-heading" className="t-h3">
          환불 요청
        </h2>
        <Button size="S" variant="secondary" onClick={onClose} disabled={busy}>
          닫기
        </Button>
      </div>
      <p className={styles.meta}>
        결제 후 7일 이내에 요청할 수 있어요. 환불할 상품과 수량을 골라 주세요.
      </p>
      {hasCoupon && (
        <ul className={styles.notes}>
          <li>쿠폰 할인을 뺀, 실제 결제한 금액이 환불돼요.</li>
          <li>
            주문 전체를 환불하면 쿠폰이 돌아와요(원래 유효기간 그대로). 일부만 환불하면 돌아오지
            않아요.
          </li>
        </ul>
      )}
      {options.length ? (
        <ul className={styles.targets}>
          {options.map((target) => {
            const quantity = selected[target.orderId] ?? 0
            return (
              <li key={target.orderId} className={styles.option}>
                <Checkbox
                  label={target.productName}
                  checked={quantity > 0}
                  disabled={busy}
                  onChange={(event) => select(target, event.target.checked ? maxOf(target) : null)}
                />
                <div className={styles.optionControls}>
                  {quantity > 0 && (
                    <div role="group" aria-label={`${target.productName} 환불 수량`}>
                      <QuantityStepper
                        value={quantity}
                        min={1}
                        max={maxOf(target)}
                        disabled={busy}
                        onChange={(value) => select(target, value)}
                      />
                    </div>
                  )}
                  <strong>
                    {formatPrice(
                      quantity > 0 ? refundEstimate(target, quantity) : target.refundAmount,
                    )}
                  </strong>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <p>지금 환불할 수 있는 상품이 없어요.</p>
      )}
      <div className={styles.total}>
        <span>예상 환불 금액</span>
        <strong className="t-price-md">{formatPrice(amount)}</strong>
      </div>
      {couponNote && <p className={styles.couponNote}>{couponNote}</p>}
      <p className={styles.meta}>최종 환불 금액은 요청할 때 확정돼요.</p>
      {failure && (
        <Alert type="warning" title="환불 요청 결과를 확인해 주세요">
          {failure} 환불 내역을 먼저 확인해 주세요.
        </Alert>
      )}
      {!confirming ? (
        <Button
          size="L"
          fullWidth
          disabled={!chosen.length || disabled || busy}
          onClick={() => setConfirming(true)}
        >
          환불 요청
        </Button>
      ) : (
        <div className={styles.confirm} role="region" aria-label="환불 요청 확인">
          <p>
            선택한 상품 {chosen.length}개, 예상 {formatPrice(amount)}을 환불할까요? 확정된 환불은
            되돌릴 수 없어요.
          </p>
          <ActionRow>
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
              돌아가기
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                void submit()
              }}
              disabled={busy || disabled}
            >
              {busy ? '요청하는 중…' : '환불 요청하기'}
            </Button>
          </ActionRow>
        </div>
      )}
    </section>
  )
}
