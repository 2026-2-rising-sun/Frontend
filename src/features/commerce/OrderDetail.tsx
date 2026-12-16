import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { CheckCircleIcon } from '../../components/icons'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, ResultState, Skeleton } from '../../components/ui'
import { sheetMessage, type SheetView } from '../../domain/orderSheets'
import { refundPending } from '../../domain/refunds'
import { useAsync } from '../../hooks/useAsync'
import { formatOrderDate, formatPrice } from '../../lib/format'
import { ItemRefundRequest } from '../refunds/ItemRefundRequest'
import { RefundDetails } from '../refunds/RefundDetails'
import { CouponReturnNotice } from './components/CouponReturnNotice'
import { OrderItemBlock, OrderItemRow } from './components/OrderItem'
import { OrderNumber } from './components/OrderNumber'
import { itemActions, itemRefund, ITEM_STATUS_LABEL } from './orderGroups'
import { useOrderCoupon } from './useOrderCoupon'
import styles from './OrderSheetPage.module.css'

/** 처리 중 환불 자동 재조회 상한(3초 × 20회 = 1분). 넘으면 멈추고 "새로고침"에 맡긴다. */
const MAX_POLLS = 20

/** 결제가 끝난 주문서(결제 완료·부분 환불·환불 완료). completed면 결제 직후 완료 화면, 아니면 주문 상세. */
export function SettledSheet({
  view,
  completed,
  warning,
  reload,
}: {
  view: SheetView
  completed: boolean
  warning: string
  reload: () => void
}) {
  const api = useApi()
  const { order, payment } = view
  const number = order.orderNumber
  const path = `/order-sheets/${encodeURIComponent(number)}`
  const [params, setParams] = useSearchParams()
  const refundFor = params.get('refund')
  // 완료 화면에서는 환불 내역·대상을 부르지 않는다.
  const history = useAsync(
    () => (completed ? Promise.resolve([]) : api.refunds.list(number)),
    [api, number, completed],
  )
  const targets = useAsync(
    () => (completed ? Promise.resolve([]) : api.refunds.targets(number)),
    [api, number, completed],
  )
  const [message, setMessage] = useState('')
  const pending = history.data?.some(refundPending) ?? false
  const reloadHistory = history.reload
  const reloadTargets = targets.reload
  const couponUsed = !!order.couponId && order.discountAmount > 0
  const { coupon, reload: reloadCoupon } = useOrderCoupon(order.couponId)
  // 환불 대상은 내역이 다시 읽힐 때마다 다시 부른다(첫 조회는 위에서 함께 시작해 중복 요청하지 않는다).
  const firstHistory = useRef(true)
  useEffect(() => {
    if (!history.updatedAt) return
    if (firstHistory.current) {
      firstHistory.current = false
      return
    }
    reloadTargets()
  }, [history.updatedAt, reloadTargets])
  // 처리 중 환불은 결과가 나올 때까지 3초마다 내역과 주문서를 다시 읽는다(최대 MAX_POLLS회).
  const [polls, setPolls] = useState(0)
  useEffect(() => {
    if (!pending || history.loading || polls >= MAX_POLLS) return
    const timer = setTimeout(() => {
      setPolls((n) => n + 1)
      reloadHistory()
      reload()
    }, 3000)
    return () => clearTimeout(timer)
  }, [pending, history.loading, polls, reloadHistory, reload])
  // 내역이 처리 중에서 끝으로 바뀐 순간 주문서·쿠폰은 아직 이전 상태일 수 있어 한 번 더 읽는다.
  const wasPending = useRef(false)
  useEffect(() => {
    if (wasPending.current && !pending) {
      reload()
      reloadCoupon()
    }
    wasPending.current = pending
  }, [pending, reload, reloadCoupon])
  const panel = useRef<HTMLDivElement>(null)
  const panelReady = !!refundFor && !!targets.data && !!history.data
  const panelFailed = (!!targets.error && !targets.data) || (!!history.error && !history.data)
  useEffect(() => {
    if (panelReady) panel.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [panelReady, refundFor])
  const setRefund = (orderItemId: number | null) =>
    setParams(
      (old) => {
        if (orderItemId === null) old.delete('refund')
        else old.set('refund', String(orderItemId))
        return old
      },
      { replace: true },
    )
  const refundPath = (id: string) =>
    `/payment-groups/${encodeURIComponent(number)}/refunds/${encodeURIComponent(id)}`
  const refreshAll = () => {
    setPolls(0)
    reload()
    reloadHistory()
    reloadCoupon()
  }
  const openRefund = (orderItemId: number) => {
    setMessage('')
    setRefund(orderItemId)
  }
  const showTargetsError = !completed && targets.error && !targets.data
  const pollingStopped = pending && polls >= MAX_POLLS
  const hasStaleHistory = history.error && history.data

  return (
    <PageContainer narrow>
      {completed ? (
        <div className={styles.hero}>
          <span className={styles.heroIcon}>
            <CheckCircleIcon size={32} />
          </span>
          <h1 className="t-h2">주문이 완료되었어요</h1>
          <p className={styles.heroText}>결제한 내용은 주문 내역에서 언제든 볼 수 있어요.</p>
        </div>
      ) : (
        <>
          <Link to="/orders/lookup" className={styles.back}>
            ← 주문 내역
          </Link>
          <h1 className="t-h1">주문 상세</h1>
          {order.createdAt && (
            <p className={styles.orderDate}>{formatOrderDate(order.createdAt)} 주문</p>
          )}
        </>
      )}
      {warning && (
        <Alert type="warning" title="최신 상태를 확인하지 못했어요">
          {warning}
        </Alert>
      )}
      {/* 완료 화면은 큰 제목이 같은 말을 하므로 상태 줄을 생략한다. */}
      {!completed && <p className={styles.sheetStatus}>{sheetMessage(payment)}</p>}

      <section className={styles.block} aria-labelledby="items-heading">
        <h2 id="items-heading" className="t-h4">
          주문 상품 {order.items.length}개
        </h2>
        {showTargetsError && (
          <Alert type="warning" title="환불 가능 여부를 확인하지 못했어요">
            아래 새로고침으로 다시 확인해 주세요.
          </Alert>
        )}
        {order.items.map((item) => {
          const refund = itemRefund(history.data, item.orderItemId)
          const target = targets.data?.find((row) => row.orderId === String(item.orderItemId))
          const isRefunding = !!refund && refundPending(refund)
          const isCouponItem =
            item.orderItemId === order.couponOrderItemId && item.discountAmount > 0
          return (
            <OrderItemBlock
              key={item.orderItemId}
              status={isRefunding ? '환불 처리 중' : ITEM_STATUS_LABEL[item.status]}
              orderItemId={item.orderItemId}
              productId={item.productId}
              detailPath={path}
              actions={completed ? [] : itemActions(item, target, !!refund)}
              onRefund={() => openRefund(item.orderItemId)}
              refundDetail={refund && refundPath(refund.id)}
              row={
                <OrderItemRow
                  name={item.productName}
                  image={item.mainImageUrl}
                  options={item.selectedOptions}
                  quantity={item.quantity}
                  refundedQuantity={target?.succeededQuantity}
                  amount={item.payableAmount}
                  note={isCouponItem ? `쿠폰 적용 -${formatPrice(item.discountAmount)}` : undefined}
                />
              }
            />
          )
        })}
      </section>

      {!completed && refundFor && (
        <div ref={panel}>
          {panelReady ? (
            <ItemRefundRequest
              key={refundFor}
              groupNumber={number}
              targets={targets.data!}
              history={history.data!}
              initial={refundFor}
              disabled={history.loading || targets.loading}
              hasCoupon={couponUsed}
              onClose={() => setRefund(null)}
              onSubmitted={(refund) => {
                setMessage(
                  refund.status === 'SUCCESS'
                    ? '환불이 완료됐어요.'
                    : refund.status === 'FAILED'
                      ? '환불이 완료되지 않았어요. 환불 내역을 확인해 주세요.'
                      : '환불 요청이 접수됐어요. 결과는 환불 내역에서 확인해 주세요.',
                )
                setRefund(null)
                refreshAll()
              }}
            />
          ) : panelFailed ? (
            <Alert type="warning" title="환불 요청을 열지 못했어요">
              환불 가능 여부를 확인하지 못했어요. 아래 새로고침으로 다시 확인해 주세요.
              <div style={{ marginTop: 8 }}>
                <Button size="S" variant="secondary" onClick={() => setRefund(null)}>
                  닫기
                </Button>
              </div>
            </Alert>
          ) : (
            <Skeleton height={200} radius={14} />
          )}
        </div>
      )}
      {message && <Alert type="info" title={message} />}

      <section className={styles.block} aria-labelledby="payment-heading">
        <h2 id="payment-heading" className="t-h4">
          결제 정보
        </h2>
        <dl className={styles.payment}>
          <div>
            <dt>상품 금액</dt>
            <dd>{formatPrice(order.totalAmount)}</dd>
          </div>
          {order.discountAmount > 0 && (
            <div>
              <dt>
                {order.couponId ? (
                  <>
                    쿠폰 할인
                    {coupon && <span className={styles.couponName}> {coupon.name}</span>}
                  </>
                ) : (
                  '할인 금액'
                )}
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

      {completed ? (
        <div className={styles.actions}>
          <ButtonLink size="L" fullWidth to={path}>
            주문 상세 보기
          </ButtonLink>
          <ButtonLink size="L" variant="secondary" fullWidth to="/">
            쇼핑 계속하기
          </ButtonLink>
        </div>
      ) : (
        <section className={styles.block} aria-labelledby="refund-heading">
          <div className={styles.blockHeading}>
            <h2 id="refund-heading" className="t-h4">
              환불 내역
            </h2>
            <Button size="S" variant="secondary" onClick={refreshAll} disabled={history.loading}>
              새로고침
            </Button>
          </div>
          <CouponReturnNotice
            sheetStatus={payment.orderStatus}
            couponId={order.couponId}
            coupon={coupon}
          />
          {pollingStopped && (
            <Alert type="info" title="환불 결과를 자동으로 확인하는 것을 멈췄어요">
              새로고침으로 다시 확인해 주세요.
            </Alert>
          )}
          {hasStaleHistory && (
            <Alert type="warning" title="최신 환불 내역을 확인하지 못했어요">
              새로고침으로 다시 확인해 주세요.
            </Alert>
          )}
          <AsyncView state={history} skeleton={<Skeleton height={120} />}>
            {(refunds) =>
              refunds.length ? (
                <>
                  {refunds.map((refund) => (
                    <div key={refund.id} className={styles.refund}>
                      <RefundDetails refund={refund} hideRecovery />
                      <Link to={refundPath(refund.id)}>환불 상세 보기</Link>
                    </div>
                  ))}
                </>
              ) : (
                <ResultState type="empty" title="환불 내역이 없어요" />
              )
            }
          </AsyncView>
        </section>
      )}
      <footer className={styles.orderNumber}>
        <OrderNumber value={number} />
      </footer>
    </PageContainer>
  )
}
