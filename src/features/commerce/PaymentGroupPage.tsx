import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, Skeleton, StatusBadge, orderBadge } from '../../components/ui'
import type { PaymentGroup } from '../../domain/types'
import { useAsync } from '../../hooks/useAsync'
import { formatRemaining, useCountdown } from '../../hooks/useCountdown'
import { useSession } from '../auth/useSession'
import { formatPrice } from '../../lib/format'
import { OrderSummary } from './components/OrderSummary'
import { PaymentGroupRefunds } from '../refunds/PaymentGroupRefunds'
import { activeCheckout, sheetPathFor } from './activeCheckout'
import styles from './OrderResultPage.module.css'
export function PaymentGroupPage() {
  const { groupNumber = '' } = useParams(); const session = useSession()
  return <PaymentGroupScope key={`${session?.memberId}:${groupNumber}`} groupNumber={groupNumber} />
}
function PaymentGroupScope({ groupNumber }: { groupNumber: string }) {
  const api = useApi()
  const navigate = useNavigate()
  const group = useAsync(() => api.paymentGroups.get(groupNumber), [api, groupNumber])
  const reload = group.reload
  // 새 주문서 번호도 옛 주문의 groupNumber로 나오지만 결제 묶음 조회는 404다. 본인 주문서면 주문서 화면으로 옮긴다.
  const [sheetMissing, setSheetMissing] = useState(false)
  const notFound = group.error?.code === 'NOT_FOUND' && !group.data
  useEffect(() => {
    if (!notFound) return
    let disposed = false
    api.orderSheets.get(groupNumber).then(
      () => {
        if (!disposed) {
          navigate(`/order-sheets/${encodeURIComponent(groupNumber)}`, { replace: true })
        }
      },
      () => { if (!disposed) setSheetMissing(true) },
    )
    return () => { disposed = true }
  }, [api, groupNumber, navigate, notFound])
  const pending = [
    'PENDING_PAYMENT', 'PAYMENT_CONFIRMING', 'CANCEL_PENDING', 'COMPENSATION_PENDING',
  ].includes(group.data?.status ?? '')
  useEffect(() => { if (!pending) return; const timer = setInterval(reload, 2000); return () => clearInterval(timer) }, [pending, reload])
  const resolvingSheet = notFound && !sheetMissing
  return <PageContainer narrow><h1 className="t-h1">통합 결제</h1>
    {group.error && group.data && <Alert type="warning" title="최신 결제 결과를 확인하지 못했어요">{group.error.message}<Button onClick={reload}>결과 다시 확인</Button></Alert>}
    {resolvingSheet ? <Skeleton height={320} /> : (
      <AsyncView state={group} skeleton={<Skeleton height={320} />}>
        {value => <GroupResult key={value.groupNumber} group={value} reload={reload} />}
      </AsyncView>
    )}
  </PageContainer>
}
function GroupResult({ group, reload }: { group: PaymentGroup; reload: () => void }) {
  const api = useApi(); const session = useSession()
  const [busy, setBusy] = useState(false); const [failure, setFailure] = useState<{ status: PaymentGroup['status']; message: string } | null>(null); const inFlight = useRef(false)
  const error = failure?.status === group.status ? failure.message : ''
  // 새 주문서로 만든 결제 전 주문도 같은 번호로 이 화면에 온다. 진행 중 주문서면 주문서에서 결제하게 한다.
  const active = useAsync(
    () => group.status === 'PENDING_PAYMENT' ? activeCheckout(api) : Promise.resolve(null),
    [api, group.status, group.groupNumber],
  )
  const sheetPath = sheetPathFor(active.data, group.groupNumber)
  // 확인 중에만 예전 방식 안내·취소를 숨긴다. 확인에 실패하면(옛 진행 주문이 있으면 409) 예전 방식 그대로 취소할 수 있어야 한다.
  const checking = group.status === 'PENDING_PAYMENT' && active.loading
  const legacyPending = group.status === 'PENDING_PAYMENT' && !checking && !sheetPath
  const remaining = useCountdown(legacyPending ? group.expiresAt : null, reload)
  const paying = group.status === 'PAYMENT_CONFIRMING'
  async function cancel() {
    if (inFlight.current || !session) return
    inFlight.current = true; setBusy(true); setFailure(null)
    try {
      await api.paymentGroups.cancel(group.groupNumber)
    } catch (cause) { setFailure({ status: group.status, message: cause instanceof Error ? cause.message : '결제 결과를 확인해 주세요.' }) }
    finally { reload(); inFlight.current = false; setBusy(false) }
  }
  const titles: Record<PaymentGroup['status'], string> = {
    PENDING_PAYMENT: sheetPath
      ? '주문서에서 결제를 진행해 주세요'
      : checking ? '결제 방법을 확인하고 있어요' : '예전 방식 주문이라 결제할 수 없어요',
    PAYMENT_CONFIRMING: '결제 결과를 확인하고 있어요',
    PAID: '통합 결제가 완료되었어요',
    FAILED: '결제에 실패했어요',
    CANCELLED: '주문이 취소되었어요',
    EXPIRED: '결제 기한이 지났어요',
    REFUNDED: '환불이 완료되었어요',
    PARTIALLY_REFUNDED: '일부 금액이 환불되었어요',
    CANCEL_PENDING: '주문 취소를 처리하고 있어요',
    COMPENSATION_PENDING: '결제 확인이 늦어 자동 취소하고 있어요',
  }
  const title = titles[group.status]
  const refunded = group.status === 'REFUNDED' || group.status === 'PARTIALLY_REFUNDED'
  const settling = group.status === 'CANCEL_PENDING' || group.status === 'COMPENSATION_PENDING'
  const sheetCheckFailed = group.status === 'PENDING_PAYMENT' && active.error
  const showRefunds = group.status === 'PAID' || refunded
  return <><Alert type={group.status === 'PAID' ? 'success' : group.status === 'FAILED' ? 'danger' : 'info'} title={title}>
    {paying
      ? '결과가 확정되기 전에는 새 결제를 만들지 않습니다. 화면을 다시 열어도 결과를 확인할 수 있어요.'
      : sheetPath ? '이 주문은 새 주문서로 결제해요.'
      : checking ? '주문서로 결제할 주문인지 확인하고 있어요.'
      : legacyPending ? '이 주문은 예전 결제 방식이라 결제할 수 없어요. 주문을 취소하고 새로 주문해 주세요.'
      : settling ? '취소 결과가 확정되면 주문 상태에 반영돼요.'
      : refunded ? '아래 환불 내역에서 환불 대상과 금액을 확인해 주세요.'
      : group.status !== 'PAID' ? '확보한 재고는 복구됩니다. 다시 구매하려면 장바구니에서 새 주문을 만들어 주세요.'
      : '상품별 주문 내역을 아래에서 확인해 주세요.'}
    {remaining !== null && <p>결제 가능 시간 {formatRemaining(remaining)}</p>}
  </Alert>
    {sheetCheckFailed && (
      <Alert type="warning" title="진행 중 주문서를 확인하지 못했어요">
        새 주문서로 만든 주문이라면 다시 확인한 뒤 주문서에서 결제해 주세요.{' '}
        <Button size="S" variant="secondary" onClick={active.reload}>다시 확인</Button>
      </Alert>
    )}
    {error && (
      <Alert type="warning" title="요청 결과를 다시 확인해 주세요">
        {error}<Button onClick={reload}>결과 다시 확인</Button>
      </Alert>
    )}
    <p className={styles.groupNumber}>결제 묶음 {group.groupNumber}</p><strong className="t-price-lg">총 {formatPrice(group.payableAmount)}</strong>{group.discountAmount > 0 && <p>상품 금액 {formatPrice(group.totalAmount)} · 쿠폰 할인 -{formatPrice(group.discountAmount)}</p>}
    {group.orders.map(order => <section key={order.orderNumber}><div className={styles.meta}><StatusBadge status={orderBadge(order.status)} /><Link to={`/orders/${encodeURIComponent(order.orderNumber)}`}>주문 {order.orderNumber}</Link></div><OrderSummary productName={order.productName} unitPrice={order.unitPrice} quantity={order.quantity} discountAmount={order.discountAmount} payableAmount={order.payableAmount} /></section>)}
    <div className={styles.actions}>
      {sheetPath && <ButtonLink fullWidth size="L" to={sheetPath}>주문서에서 결제하기</ButtonLink>}
      {legacyPending && (
        <Button fullWidth variant="secondary" onClick={() => { void cancel() }} disabled={busy}>
          {busy ? '취소 중…' : '전체 주문 취소'}
        </Button>
      )}
      {paying && <Button variant="secondary" onClick={reload}>결과 다시 확인</Button>}<ButtonLink variant="secondary" to="/cart">장바구니</ButtonLink><ButtonLink to="/orders/lookup">내 주문 목록</ButtonLink>
    </div>
    {showRefunds && <PaymentGroupRefunds group={group} onUpdated={reload} />}
  </>
}
