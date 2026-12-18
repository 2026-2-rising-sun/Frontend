import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { CheckCircleIcon } from '../../components/icons'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink } from '../../components/ui'
import { orderItemName, orderPath, type Order } from '../../domain/orders'
import { itemRefund, refundPath, REFUND_STATUS_LABEL, type Refund } from '../../domain/refunds'
import { useAsync } from '../../hooks/useAsync'
import { formatFullDateTime, formatPrice } from '../../lib/format'
import { ItemRefundRequest } from '../refunds/ItemRefundRequest'
import { OrderItemBlock, OrderItemRow } from './components/OrderItem'
import layout from './CheckoutPage.module.css'
import styles from './OrderSheetPage.module.css'

/** 처리 중 환불 자동 재조회 상한(3초 × 20회 = 1분). 넘으면 멈추고 "새로고침"에 맡긴다. */
const MAX_POLLS = 20

/** 결제가 끝난 주문. completed면 결제 직후 완료 화면, 아니면 주문 상세와 환불. */
export function OrderDetail({ order, completed, warning, reload }: {
  order: Order
  completed: boolean
  warning: string
  reload: () => void
}) {
  return <PageContainer>
    {completed ? (
      <div className={styles.hero}>
        <span className={styles.heroIcon}><CheckCircleIcon size={32} /></span>
        <h1 className="t-h1">주문이 완료되었어요</h1>
        <div className={styles.actions}>
          <ButtonLink variant="secondary" to={orderPath(order.orderNumber)}>주문 상세 보기</ButtonLink>
          <ButtonLink to="/">쇼핑 계속하기</ButtonLink>
        </div>
      </div>
    ) : (
      <div>
        <Link to="/orders/lookup" className={styles.back}><span aria-hidden="true">← </span>주문 내역</Link>
        <h1 className="t-h1">주문 상세</h1>
      </div>
    )}
    {warning && <Alert type="warning" title={warning} />}
    <div className={layout.layout}>
      <div className={layout.main}>
        {completed ? (
          <section className={styles.block} aria-labelledby="items-heading">
            <h2 id="items-heading" className="t-h4">주문 상품 {order.items.length}개</h2>
            {order.items.map(item => <div key={item.orderItemId} className={styles.line}><OrderItemRow item={item} showDiscount /></div>)}
          </section>
        ) : <OrderWithRefunds order={order} reload={reload} />}
      </div>
      <aside className={layout.side}><PaymentSummary order={order} /></aside>
    </div>
  </PageContainer>
}

function PaymentSummary({ order }: { order: Order }) {
  return <section className={layout.card} aria-labelledby="payment-heading">
    <h2 id="payment-heading" className="t-h4">결제 정보</h2>
    <dl className={layout.rows}>
      <div><dt>주문번호</dt><dd>{order.orderNumber}</dd></div>
      <div><dt>주문 일시</dt><dd>{formatFullDateTime(order.createdAt)}</dd></div>
      <div><dt>상품 금액</dt><dd>{formatPrice(order.totalAmount)}</dd></div>
      {order.discountAmount > 0 && <div><dt>쿠폰 할인</dt><dd>-{formatPrice(order.discountAmount)}</dd></div>}
      {!!order.shippingFee && <div><dt>배송비</dt><dd>{formatPrice(order.shippingFee)}</dd></div>}
    </dl>
    <div className={layout.total}><span>결제 금액</span><strong>{formatPrice(order.paymentAmount)}</strong></div>
  </section>
}

function OrderWithRefunds({ order, reload }: { order: Order; reload: () => void }) {
  const api = useApi()
  const number = order.orderNumber
  const [params, setParams] = useSearchParams()
  const refundFor = Number(params.get('refund'))
  const refunding = order.items.some(item => item.orderItemId === refundFor)
  const refunds = useAsync(() => api.refunds.list(number), [api, number])
  const [message, setMessage] = useState('')
  const pending = refunds.data?.some(refund => refund.status === 'PENDING') ?? false
  const reloadRefunds = refunds.reload
  // 처리 중 환불은 결과가 나올 때까지 3초마다 환불 내역과 주문을 다시 읽는다(최대 MAX_POLLS회).
  const [polls, setPolls] = useState(0)
  useEffect(() => {
    if (!pending || refunds.loading || polls >= MAX_POLLS) return
    const timer = setTimeout(() => {
      setPolls(n => n + 1)
      reloadRefunds()
    }, 3000)
    return () => clearTimeout(timer)
  }, [pending, refunds.loading, polls, reloadRefunds])
  // 환불이 끝난 순간 주문은 아직 이전 상태라 한 번 더 읽는다.
  const wasPending = useRef(false)
  useEffect(() => {
    if (wasPending.current && !pending) reload()
    wasPending.current = pending
  }, [pending, reload])
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (refunding) panel.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [refunding, refundFor])
  const setRefund = (orderItemId: number | null) => setParams(old => {
    if (orderItemId === null) old.delete('refund')
    else old.set('refund', String(orderItemId))
    return old
  }, { replace: true })
  const refreshAll = () => { setPolls(0); reload(); reloadRefunds() }

  return <>
    <section className={styles.block} aria-labelledby="items-heading">
      <h2 id="items-heading" className="t-h4">주문 상품 {order.items.length}개</h2>
      {order.items.map(item => (
        <div key={item.orderItemId} className={styles.line}><OrderItemBlock
          order={order}
          item={item}
          refund={itemRefund(refunds.data, item.orderItemId)}
          onRefund={() => { setMessage(''); setRefund(item.orderItemId) }}
        /></div>
      ))}
    </section>
    {refunding && (
      <div ref={panel}>
        <ItemRefundRequest
          key={refundFor}
          order={order}
          initial={refundFor}
          onClose={() => setRefund(null)}
          onRejected={refreshAll}
          onSubmitted={receipt => {
            setMessage(receipt.status === 'FAILED'
              ? '환불이 완료되지 않았어요. 환불 내역을 확인하고 다시 신청해 주세요.'
              : `환불을 ${receipt.status === 'SUCCEEDED' ? '완료했어요' : '접수했어요'}. 환불 금액은 ${formatPrice(receipt.amount)}이에요.`)
            setRefund(null)
            refreshAll()
          }}
        />
      </div>
    )}
    {message && <Alert type="info" title={message} />}
    {refunds.error && !refunds.data && (
      <Alert type="warning" title="환불 내역을 불러오지 못했어요"><Button size="S" variant="secondary" onClick={refreshAll} disabled={refunds.loading}>다시 시도</Button></Alert>
    )}
    {!!refunds.data?.length && <section className={styles.block} aria-labelledby="refund-heading">
      <div className={styles.blockHeading}>
        <h2 id="refund-heading" className="t-h4">환불 내역</h2>
        <Button size="S" variant="secondary" onClick={refreshAll} disabled={refunds.loading}>새로고침</Button>
      </div>
      {pending && polls >= MAX_POLLS && <Alert type="info" title="환불을 처리하고 있어요" />}
      {refunds.error && <Alert type="warning" title="최신 환불 내역을 확인하지 못했어요" />}
      {refunds.data.map(refund => <RefundRow key={refund.requestId} order={order} refund={refund} />)}
    </section>}
  </>
}

function RefundRow({ order, refund }: { order: Order; refund: Refund }) {
  const name = (orderItemId: number) => {
    const item = order.items.find(row => row.orderItemId === orderItemId)
    return item ? orderItemName(item) : '상품 정보를 불러올 수 없어요'
  }
  return <article className={styles.refund} aria-label={`환불 ${refund.requestId}`}>
    <div className={styles.blockHeading}><h3 className={styles.refundStatus}>{REFUND_STATUS_LABEL[refund.status]}</h3><strong>{formatPrice(refund.amount)}</strong></div>
    {refund.items.map(item => <p key={item.orderItemId}>{name(item.orderItemId)} · {item.quantity}개</p>)}
    <div className={styles.blockHeading}><p className={styles.itemMeta}>신청 {formatFullDateTime(refund.requestedAt)}</p><Link className={styles.more} to={refundPath(order.orderNumber, refund.requestId)}>환불 상세 보기</Link></div>
  </article>
}
