import { useState } from 'react'
import { useApi } from '../../app/apiContext'
import { Alert, Button, Checkbox, QuantityStepper } from '../../components/ui'
import {
  orderItemInput,
  orderItemName,
  type Order,
  type OrderItem,
  type OrderItemInput,
} from '../../domain/orders'
import { useAsync } from '../../hooks/useAsync'
import { formatRemaining, useCountdown } from '../../hooks/useCountdown'
import { formatPrice } from '../../lib/format'
import { allMyCoupons, applicableCoupons } from '../coupons/applicableCoupons'
import { CouponPicker } from '../coupons/CouponPicker'
import { OrderItemRow } from './components/OrderItem'
import styles from './CheckoutPage.module.css'

/** 결제 전 주문서. 수량·쿠폰을 바꾸면 서버가 금액을 다시 계산한 주문을 돌려준다. */
export function OrderForm({ order, busy, ready, canRetryApproval, onChange, onPay, onRetryApproval, onElapsed }: {
  order: Order
  busy: boolean
  /** 결제창 설정이 있는지 */
  ready: boolean
  /** 승인 응답을 받지 못한 인증 결과가 남아 있는지 */
  canRetryApproval: boolean
  onChange: (items: OrderItemInput[]) => Promise<void>
  onPay: () => Promise<void>
  onRetryApproval: () => void
  onElapsed: () => void
}) {
  const api = useApi()
  const coupons = useAsync(() => allMyCoupons(api.coupons.mine), [api])
  // 동의한 금액을 기억한다. 금액이 바뀌면 다시 동의해야 한다.
  const [agreedAmount, setAgreedAmount] = useState<number | null>(null)
  const remaining = useCountdown(order.status === 'PENDING' ? order.expiresAt : null, onElapsed)
  const expired = remaining === 0
  const amount = order.paymentAmount
  const agreed = agreedAmount === amount
  // 주문을 바꾸거나 결제하면 쿠폰 상태도 바뀔 수 있어(사용 불가 포함) 내 쿠폰을 다시 읽는다.
  const change = (target: OrderItem, next: Partial<OrderItemInput>) =>
    void onChange(order.items.map(item => item === target ? { ...orderItemInput(item), ...next } : orderItemInput(item))).then(coupons.reload)
  return <div className={styles.layout}>
    <div className={styles.main}>
      <section className={styles.card} aria-labelledby="order-items"><h2 id="order-items" className="t-h4">주문 상품 {order.items.length}개</h2>
        {order.items.map(item => {
          const name = orderItemName(item)
          return <div key={item.orderItemId} className={styles.item} role="group" aria-label={name}>
            <OrderItemRow item={item} showDiscount />
            <div className={styles.itemControls}>
              <QuantityStepper value={item.quantity} disabled={busy || expired} onChange={quantity => change(item, { quantity })} />
              <CouponPicker
                name={name}
                value={item.memberCouponId}
                coupons={coupons.data && applicableCoupons(coupons.data, item, order.items)}
                disabled={busy || expired}
                onChange={memberCouponId => change(item, { memberCouponId })}
              />
            </div>
          </div>
        })}
        {coupons.error && <Alert type="warning" title="쿠폰을 불러오지 못했어요"><Button size="S" variant="secondary" onClick={coupons.reload}>다시 시도</Button></Alert>}
      </section>
    </div>
    <aside className={styles.side}><section className={styles.card} aria-labelledby="order-amount"><h2 id="order-amount" className="t-h4">결제 정보</h2>
      <dl className={styles.rows}>
        <div><dt>상품 금액</dt><dd>{formatPrice(order.totalAmount)}</dd></div>
        {order.discountAmount > 0 && <div><dt>쿠폰 할인</dt><dd>-{formatPrice(order.discountAmount)}</dd></div>}
        {!!order.shippingFee && <div><dt>배송비</dt><dd>{formatPrice(order.shippingFee)}</dd></div>}
      </dl>
      <div className={styles.total}><span>결제 금액</span><strong>{formatPrice(amount)}</strong></div>
      {/* 매초 바뀌는 값이라 role="status" 밖에 둔다. 화면 낭독기가 매초 읽지 않게. */}
      {remaining !== null && (expired
        ? <p className={styles.remaining}>결제 가능 시간이 지났어요.</p>
        : <p className={styles.remaining}><strong>{formatRemaining(remaining)}</strong> 안에 결제해 주세요</p>)}
      {amount < 1 && <Alert type="warning" title="0원은 결제할 수 없어요">쿠폰이나 수량을 바꿔 주세요.</Alert>}
      {!ready && <Alert type="warning" title="지금은 결제할 수 없어요" />}
      {canRetryApproval ? <>
        <Alert type="warning" title="결제 결과를 확인하지 못했어요" />
        <Button size="L" fullWidth disabled={busy || expired} onClick={onRetryApproval}>결제 결과 다시 확인</Button>
      </> : <>
        <Checkbox label="주문 내용을 확인했으며 결제에 동의합니다" checked={agreed} disabled={busy} onChange={event => setAgreedAmount(event.target.checked ? amount : null)} />
        <Button size="L" fullWidth disabled={busy || expired || !ready || !agreed || amount < 1} onClick={() => { void onPay().then(coupons.reload) }}>{busy ? '처리 중…' : `${formatPrice(amount)} 결제하기`}</Button>
      </>}
    </section></aside>
  </div>
}
