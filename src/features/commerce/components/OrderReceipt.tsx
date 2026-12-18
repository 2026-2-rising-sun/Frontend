import type { Order } from '../../../domain/orders'
import { formatPrice } from '../../../lib/format'
import styles from '../OrderSheetPage.module.css'
import { OrderItemRow } from './OrderItem'
import { OrderNumber } from './OrderNumber'

/** 금액과 상품 순서의 주문 요약. 할인·배송비가 없으면 해당 줄을 숨긴다. */
export function OrderReceipt({ order }: { order: Order }) {
  return <section className={styles.receipt} aria-label="주문 내용">
    <div className={styles.amount}>
      <span>결제 금액</span>
      <strong className="t-price-lg">{formatPrice(order.paymentAmount)}</strong>
    </div>
    {(order.discountAmount > 0 || !!order.shippingFee) && <dl className={styles.breakdown}>
      <div><dt>상품 금액</dt><dd>{formatPrice(order.totalAmount)}</dd></div>
      {order.discountAmount > 0 && <div><dt>쿠폰 할인</dt><dd>-{formatPrice(order.discountAmount)}</dd></div>}
      {!!order.shippingFee && <div><dt>배송비</dt><dd>{formatPrice(order.shippingFee)}</dd></div>}
    </dl>}
    <div className={styles.items}>
      {order.items.map(item => <OrderItemRow key={item.orderItemId} item={item} />)}
    </div>
    <OrderNumber value={order.orderNumber} />
  </section>
}
