import { useCallback, useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, Skeleton } from '../../components/ui'
import { REFUND_STATUS_LABEL, refundPending } from '../../domain/refunds'
import { useAsync } from '../../hooks/useAsync'
import { formatFullDateTime, formatOrderDate, formatPrice } from '../../lib/format'
import { useSession } from '../auth/useSession'
import { ActionRow, OrderItemRow } from '../commerce/components/OrderItem'
import { OrderNumber } from '../commerce/components/OrderNumber'
import { CouponReturnNotice } from '../commerce/components/CouponReturnNotice'
import { useOrderCoupon } from '../commerce/useOrderCoupon'
import styles from './refunds.module.css'

export function BuyerRefundDetailPage() {
  const { groupNumber = '', refundId = '' } = useParams()
  const session = useSession()
  return (
    <BuyerRefundDetail
      key={`${session?.memberId}:${groupNumber}:${refundId}`}
      groupNumber={groupNumber}
      refundId={refundId}
    />
  )
}

function BuyerRefundDetail({ groupNumber, refundId }: { groupNumber: string; refundId: string }) {
  const api = useApi()
  const refund = useAsync(
    () => api.refunds.get(groupNumber, refundId),
    [api, groupNumber, refundId],
  )
  // 환불 응답에는 이미지·옵션이 없어 주문서 항목(orderItemId = 환불 대상 orderId)에서 가져온다. 못 읽으면 기본 이미지.
  const sheet = useAsync(
    () => api.orderSheets.get(groupNumber).catch(() => null),
    [api, groupNumber],
  )
  const { coupon, reload: reloadCoupon } = useOrderCoupon(sheet.data?.order.couponId ?? null)
  const pending = refund.data ? refundPending(refund.data) : false
  const reloadRefund = refund.reload
  const reloadSheet = sheet.reload
  // 환불을 다시 읽을 때 주문서·쿠폰도 다시 읽는다(환불 완료 뒤 주문서 상태·쿠폰 복원이 늦게 반영된다).
  const reload = useCallback(() => {
    reloadRefund()
    reloadSheet()
    reloadCoupon()
  }, [reloadRefund, reloadSheet, reloadCoupon])
  useEffect(() => {
    if (!pending || refund.loading) return
    const timer = setTimeout(reload, 3000)
    return () => clearTimeout(timer)
  }, [pending, refund.loading, reload])
  return (
    <PageContainer narrow>
      <h1 className="t-h1">환불 상세</h1>
      {refund.error && refund.data && (
        <Alert type="warning" title="최신 환불 상태를 확인하지 못했어요">
          마지막으로 확인한 결과입니다. 다시 조회해 주세요.
        </Alert>
      )}
      <AsyncView state={refund} skeleton={<Skeleton height={240} />}>
        {(value) => (
          <article className={styles.detail}>
            <div className={styles.detailHeader}>
              <div className={styles.detailMeta}>
                <p className={styles.detailDate}>{formatOrderDate(value.requestedAt)} 신청</p>
                <OrderNumber value={groupNumber} />
              </div>
              <Link
                to={`/order-sheets/${encodeURIComponent(groupNumber)}`}
                className={styles.detailLink}
              >
                주문 상세
              </Link>
            </div>
            <h2 className="t-h3">{REFUND_STATUS_LABEL[value.status]}</h2>
            {sheet.data && (
              <CouponReturnNotice
                sheetStatus={sheet.data.payment.orderStatus}
                couponId={sheet.data.order.couponId}
                coupon={coupon}
              />
            )}
            {value.status === 'FAILED' && (
              <Alert type="warning" title="환불이 완료되지 않았어요">
                주문 상세에서 환불 가능 여부를 다시 확인해 주세요.
              </Alert>
            )}

            <section className={styles.detailBlock} aria-labelledby="refund-items-heading">
              <h3 id="refund-items-heading" className="t-h4">
                환불 상품 {value.targets.length}개
              </h3>
              {value.targets.map((target) => {
                const item = sheet.data?.order.items.find(
                  (row) => String(row.orderItemId) === target.orderId,
                )
                return (
                  <div key={target.orderId} className={styles.detailItem}>
                    <OrderItemRow
                      name={target.productName}
                      image={item?.mainImageUrl ?? null}
                      options={item?.selectedOptions}
                      quantity={target.quantity}
                      amount={target.refundAmount}
                    />
                    <ActionRow>
                      <ButtonLink
                        variant="secondary"
                        to={`/products/${encodeURIComponent(target.productId)}`}
                      >
                        재구매
                      </ButtonLink>
                    </ActionRow>
                  </div>
                )
              })}
            </section>

            <section className={styles.detailBlock} aria-labelledby="refund-request-info">
              <h3 id="refund-request-info" className="t-h4">
                환불 신청 정보
              </h3>
              <dl className={styles.facts}>
                <div>
                  <dt>신청 일시</dt>
                  <dd>{formatFullDateTime(value.requestedAt)}</dd>
                </div>
                <div>
                  <dt>완료 일시</dt>
                  <dd>{value.resolvedAt ? formatFullDateTime(value.resolvedAt) : '처리 중'}</dd>
                </div>
              </dl>
            </section>

            <section className={styles.detailBlock} aria-labelledby="refund-amount-info">
              <h3 id="refund-amount-info" className="t-h4">
                환불 정보
              </h3>
              <dl className={styles.facts}>
                <div>
                  <dt>상태</dt>
                  <dd>{REFUND_STATUS_LABEL[value.status]}</dd>
                </div>
                <div className={styles.factTotal}>
                  <dt>환불 금액</dt>
                  <dd>{formatPrice(value.refundAmount)}</dd>
                </div>
              </dl>
            </section>
          </article>
        )}
      </AsyncView>
      <Button variant="secondary" onClick={reload} disabled={refund.loading}>
        상태 새로고침
      </Button>
    </PageContainer>
  )
}
