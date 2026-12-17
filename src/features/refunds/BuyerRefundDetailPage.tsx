import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, Skeleton } from '../../components/ui'
import { ApiError } from '../../domain/errors'
import { orderPath } from '../../domain/orders'
import { REFUND_STATUS_LABEL } from '../../domain/refunds'
import { useAsync } from '../../hooks/useAsync'
import { formatFullDateTime, formatOrderDate, formatPrice } from '../../lib/format'
import { useSession } from '../auth/useSession'
import { ActionRow, OrderItemRow } from '../commerce/components/OrderItem'
import { OrderNumber } from '../commerce/components/OrderNumber'
import styles from './refunds.module.css'

export function BuyerRefundDetailPage() {
  const { groupNumber = '', refundId = '' } = useParams()
  const session = useSession()
  return <BuyerRefundDetail key={`${session?.memberId}:${groupNumber}:${refundId}`} number={groupNumber} refundId={refundId} />
}

function BuyerRefundDetail({ number, refundId }: { number: string; refundId: string }) {
  const api = useApi()
  // 환불 한 건만 읽는 API가 없어 주문의 환불 내역에서 찾는다. 상품 이름·사진은 주문의 같은 품목에서 가져온다.
  const state = useAsync(async () => {
    const [refunds, order] = await Promise.all([api.refunds.list(number), api.orders.get(number)])
    const refund = refunds.find(row => String(row.requestId) === refundId)
    if (!refund) throw new ApiError('NOT_FOUND', '환불 내역을 찾을 수 없어요.')
    return { refund, order }
  }, [api, number, refundId])
  const pending = state.data?.refund.status === 'PENDING'
  const reload = state.reload
  useEffect(() => {
    if (!pending || state.loading) return
    const timer = setTimeout(reload, 3000)
    return () => clearTimeout(timer)
  }, [pending, state.loading, reload])
  return <PageContainer narrow>
    <h1 className="t-h1">환불 상세</h1>
    {state.error && state.data && <Alert type="warning" title="최신 환불 상태를 확인하지 못했어요">마지막으로 확인한 결과입니다. 다시 조회해 주세요.</Alert>}
    <AsyncView state={state} skeleton={<Skeleton height={240} />}>
      {({ refund, order }) => <article className={styles.detail}>
        <div className={styles.detailHeader}>
          <div className={styles.detailMeta}>
            <p className={styles.detailDate}>{formatOrderDate(refund.requestedAt)} 신청</p>
            <OrderNumber value={number} />
          </div>
          <Link to={orderPath(number)} className={styles.detailLink}>주문 상세</Link>
        </div>
        <h2 className="t-h3">{REFUND_STATUS_LABEL[refund.status]}</h2>
        {refund.status === 'FAILED' && (
          <Alert type="warning" title="환불이 완료되지 않았어요">주문 상세에서 다시 신청해 주세요.</Alert>
        )}
        {order.items.some(item => item.memberCouponId && refund.items.some(row => row.orderItemId === item.orderItemId)) && (
          <p className={styles.couponNote}>쿠폰을 쓴 품목의 수량을 모두 환불하면 쿠폰을 돌려드려요.</p>
        )}

        <section className={styles.detailBlock} aria-labelledby="refund-items-heading">
          <h3 id="refund-items-heading" className="t-h4">환불 상품 {refund.items.length}개</h3>
          {refund.items.map(row => {
            const item = order.items.find(candidate => candidate.orderItemId === row.orderItemId)
            return item && <div key={row.orderItemId} className={styles.detailItem}>
              <OrderItemRow item={item} quantity={row.quantity} amount={row.amount} />
              <ActionRow>
                <ButtonLink variant="secondary" to={`/products/${encodeURIComponent(item.productId)}`}>재구매</ButtonLink>
              </ActionRow>
            </div>
          })}
        </section>

        <section className={styles.detailBlock} aria-labelledby="refund-info">
          <h3 id="refund-info" className="t-h4">환불 정보</h3>
          <dl className={styles.facts}>
            <div><dt>신청 일시</dt><dd>{formatFullDateTime(refund.requestedAt)}</dd></div>
            <div><dt>{refund.status === 'FAILED' ? '처리 일시' : '완료 일시'}</dt><dd>{refund.completedAt ? formatFullDateTime(refund.completedAt) : '처리 중'}</dd></div>
            <div className={styles.factTotal}><dt>환불 금액</dt><dd>{formatPrice(refund.amount)}</dd></div>
          </dl>
        </section>
      </article>}
    </AsyncView>
    <Button variant="secondary" onClick={reload} disabled={state.loading}>상태 새로고침</Button>
  </PageContainer>
}
