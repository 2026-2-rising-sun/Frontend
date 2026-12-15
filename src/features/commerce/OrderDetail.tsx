import { Link } from 'react-router-dom'
import { CheckCircleIcon } from '../../components/icons'
import { PageContainer } from '../../components/PageContainer'
import { Alert, ButtonLink } from '../../components/ui'
import { sheetMessage, type SheetView } from '../../domain/orderSheets'
import { formatOrderDate, formatPrice } from '../../lib/format'
import { OrderItemBlock, OrderItemRow } from './components/OrderItem'
import { OrderNumber } from './components/OrderNumber'
import { itemActions, ITEM_STATUS_LABEL } from './orderGroups'
import { useOrderCoupon } from './useOrderCoupon'
import styles from './OrderSheetPage.module.css'

/** 결제가 끝난 주문서(결제 완료·부분 환불·환불 완료). completed면 결제 직후 완료 화면, 아니면 주문 상세. */
export function SettledSheet({ view, completed, warning }: {
  view: SheetView
  completed: boolean
  warning: string
}) {
  const { order, payment } = view
  const path = `/order-sheets/${encodeURIComponent(order.orderNumber)}`
  const couponUsed = !!order.couponId && order.discountAmount > 0
  const coupon = useOrderCoupon(couponUsed ? order.couponId : null)

  return <PageContainer narrow>
    {completed ? (
      <div className={styles.hero}>
        <span className={styles.heroIcon}><CheckCircleIcon size={32} /></span>
        <h1 className="t-h2">주문이 완료되었어요</h1>
        <p className={styles.heroText}>결제한 내용은 주문 내역에서 언제든 볼 수 있어요.</p>
      </div>
    ) : (
      <>
        <Link to="/orders/lookup" className={styles.back}>← 주문 내역</Link>
        <h1 className="t-h1">주문 상세</h1>
        {order.createdAt && (
          <p className={styles.orderDate}>{formatOrderDate(order.createdAt)} 주문</p>
        )}
      </>
    )}
    {warning && <Alert type="warning" title="최신 상태를 확인하지 못했어요">{warning}</Alert>}
    {/* 완료 화면은 큰 제목이 같은 말을 하므로 상태 줄을 생략한다. */}
    {!completed && <p className={styles.sheetStatus}>{sheetMessage(payment)}</p>}

    <section className={styles.block} aria-labelledby="items-heading">
      <h2 id="items-heading" className="t-h4">주문 상품 {order.items.length}개</h2>
      {order.items.map(item => {
        const isCouponItem = item.orderItemId === order.couponOrderItemId && item.discountAmount > 0
        return (
          <OrderItemBlock
            key={item.orderItemId}
            status={ITEM_STATUS_LABEL[item.status]}
            orderItemId={item.orderItemId}
            productId={item.productId}
            detailPath={path}
            actions={completed ? [] : itemActions(item)}
            row={
              <OrderItemRow
                name={item.productName}
                image={item.mainImageUrl}
                options={item.selectedOptions}
                quantity={item.quantity}
                amount={item.payableAmount}
                note={isCouponItem ? `쿠폰 적용 -${formatPrice(item.discountAmount)}` : undefined}
              />
            }
          />
        )
      })}
    </section>

    <section className={styles.block} aria-labelledby="payment-heading">
      <h2 id="payment-heading" className="t-h4">결제 정보</h2>
      <dl className={styles.payment}>
        <div><dt>상품 금액</dt><dd>{formatPrice(order.totalAmount)}</dd></div>
        {order.discountAmount > 0 && (
          <div>
            <dt>
              {order.couponId ? (
                <>
                  쿠폰 할인
                  {coupon && <span className={styles.couponName}> {coupon.name}</span>}
                </>
              ) : '할인 금액'}
            </dt>
            <dd>-{formatPrice(order.discountAmount)}</dd>
          </div>
        )}
        <div className={styles.paymentTotal}>
          <dt>결제 금액</dt>
          <dd>{formatPrice(order.payableAmount)}</dd>
        </div>
      </dl>
    </section>

    {completed && <div className={styles.actions}>
      <ButtonLink size="L" fullWidth to={path}>주문 상세 보기</ButtonLink>
      <ButtonLink size="L" variant="secondary" fullWidth to="/">쇼핑 계속하기</ButtonLink>
    </div>}
    <footer className={styles.orderNumber}><OrderNumber value={order.orderNumber} /></footer>
  </PageContainer>
}
