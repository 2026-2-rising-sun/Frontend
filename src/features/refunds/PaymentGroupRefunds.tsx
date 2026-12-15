import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { Alert, Button, ResultState, Skeleton } from '../../components/ui'
import { refundPending, remainingRefundAmount } from '../../domain/refunds'
import type { PaymentGroup } from '../../domain/types'
import { useAsync } from '../../hooks/useAsync'
import { formatPrice } from '../../lib/format'
import { useSession } from '../auth/useSession'
import { requestIdentity } from '../commerce/checkoutRecovery'
import { SelectedRefundRequest } from './SelectedRefundRequest'
import { RefundDetails } from './RefundDetails'
import styles from './refunds.module.css'

/** 환불에 필요한 값만 받는다. */
type RefundGroup = Pick<PaymentGroup, 'groupNumber' | 'payableAmount'> & { status: string }

/** 예전 결제 묶음 화면의 환불. 새 주문서의 주문 상세는 OrderDetail(ItemRefundRequest)이 맡는다. */
export function PaymentGroupRefunds({ group, onUpdated }: {
  group: RefundGroup
  onUpdated: () => void
}) {
  const api = useApi()
  const session = useSession()
  const history = useAsync(() => api.refunds.list(group.groupNumber), [api, group.groupNumber])
  const targets = useAsync(
    () => api.refunds.targets(group.groupNumber),
    [api, group.groupNumber, history.updatedAt],
  )
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const inFlight = useRef(false)
  const pending = history.data?.some(refundPending) ?? false
  const reload = history.reload
  useEffect(() => {
    if (!pending || history.loading) return
    const timer = setTimeout(() => { reload(); onUpdated() }, 3000)
    return () => clearTimeout(timer)
  }, [pending, history.loading, reload, onUpdated])
  const amount = remainingRefundAmount(group.payableAmount, history.data ?? [])
  const fullyRefunded = history.data?.some((refund) => refund.status === 'SUCCESS' && refund.cumulativeRefundAmount >= group.payableAmount) ?? false
  const hasSuccessfulRefund = history.data?.some(refund => refund.status === 'SUCCESS') ?? false
  const canRequest = !hasSuccessfulRefund && !fullyRefunded && group.status === 'PAID' && !!history.data && !history.loading && !history.error && !pending
  async function requestRefund() {
    if (!canRequest || !session || inFlight.current) return
    inFlight.current = true
    setBusy(true); setFailure(''); setMessage('')
    const previousFailures = history.data!.filter((refund) => refund.status === 'FAILED').map((refund) => refund.id).sort()
    const identity = requestIdentity(session.memberId, `full-refund:${group.groupNumber}`, { previousFailures })
    try {
      const result = await api.refunds.requestFull(group.groupNumber, identity.key)
      setMessage(result.status === 'SUCCESS' ? '전체 환불이 완료됐어요.' : result.status === 'FAILED' ? '환불이 완료되지 않았어요. 환불 내역을 확인해 주세요.' : '환불 요청이 접수됐어요. 완료 여부는 환불 내역에서 확인해 주세요.')
      setConfirming(false)
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '환불 요청 결과를 확인하지 못했어요.')
    } finally {
      history.reload(); onUpdated(); inFlight.current = false; setBusy(false)
    }
  }
  const request = <>
    {hasSuccessfulRefund && !fullyRefunded && <Alert type="info" title="일부 상품의 환불 이력이 있어요">아래에서 환불 가능한 남은 상품을 선택할 수 있어요.</Alert>}
    <SelectedRefundRequest
      groupNumber={group.groupNumber}
      history={history}
      targets={targets}
      onUpdated={onUpdated}
    />
    {canRequest && !confirming && <Button variant="secondary" onClick={() => setConfirming(true)}>전체 환불 요청</Button>}
    {confirming && <div className={styles.card} role="region" aria-label="전체 환불 확인">
      <h3 className="t-h3">이 결제의 상품 전체를 환불할까요?</h3>
      <p>환불 예상 금액 <strong>{formatPrice(amount)}</strong></p>
      <p>대상 상품의 전체 수량을 환불하며, 일부 수량을 선택할 수 없어요. 확정된 환불은 되돌릴 수 없어요.</p>
      <div className={styles.actions}><Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>돌아가기</Button><Button variant="danger" disabled={!canRequest || busy} onClick={() => { void requestRefund() }}>{busy ? '접수 확인 중…' : '확인하고 전체 환불 요청'}</Button></div>
    </div>}
  </>
  const hasStaleHistory = history.error && history.data
  return <section className={styles.section} aria-labelledby="refund-heading">
    {message && <Alert type="info" title={message} />}
    {failure && (
      <Alert type="warning" title="요청 결과를 확인해 주세요">
        {failure} 환불 내역을 먼저 확인해 주세요.
      </Alert>
    )}
    <div className={styles.heading}>
      <h2 id="refund-heading" className="t-h2">환불</h2>
      <Button variant="secondary" size="S" onClick={reload} disabled={history.loading || busy}>
        환불 내역 새로고침
      </Button>
    </div>
    <p>결제 후 7일 이내에 환불을 요청해 주세요. 환불 가능 여부와 최종 금액은 요청할 때 다시 확인해요.</p>
    {hasStaleHistory && (
      <Alert type="warning" title="최신 환불 내역을 확인하지 못했어요">
        다시 조회한 뒤 환불을 요청해 주세요.
      </Alert>
    )}
    <AsyncView state={history} skeleton={<Skeleton height={150} />}>
      {(refunds) => refunds.length ? (
        <div className={styles.section}>
          {refunds.map((refund) => (
            <div key={refund.id}>
              <RefundDetails refund={refund} />
              <Link
                to={`/payment-groups/${encodeURIComponent(group.groupNumber)}/refunds/${encodeURIComponent(refund.id)}`}
              >
                환불 {refund.id} 상세 보기
              </Link>
            </div>
          ))}
        </div>
      ) : (
        <ResultState type="empty" title="환불 내역이 없어요" />
      )}
    </AsyncView>
    {request}
  </section>
}
