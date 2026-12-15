import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, ResultState, Skeleton, StatusBadge, orderBadge } from '../../components/ui'
import { ApiError } from '../../domain/errors'
import type { Order } from '../../domain/types'
import { useAsync } from '../../hooks/useAsync'
import { formatRemaining, useCountdown } from '../../hooks/useCountdown'
import { formatFullDateTime } from '../../lib/format'
import { OrderSummary } from './components/OrderSummary'
import { OrderNumber } from './components/OrderNumber'
import { activeCheckout, sheetPathFor } from './activeCheckout'
import styles from './OrderResultPage.module.css'

/** 결과가 확정되지 않은 동안(결제 확인 중) 결과를 다시 확인하는 주기 */
const POLL_INTERVAL_MS = 2000

export function OrderResultPage() {
  const { orderNumber = '' } = useParams()
  const api = useApi()
  const order = useAsync(() => api.orders.lookup(orderNumber), [api, orderNumber])

  const confirming = [
    'CONFIRMING', 'UNPAID', 'CANCEL_PENDING', 'COMPENSATION_PENDING',
  ].includes(order.data?.status ?? '')
  const reload = order.reload
  useEffect(() => {
    if (!confirming) return
    const timer = setInterval(reload, POLL_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [confirming, reload])

  return (
    <PageContainer narrow>
      <h1 className="t-h1">주문 결과</h1>
      <AsyncView state={order} skeleton={<Skeleton height={320} radius={14} />}>
        {(o) => <OrderResult order={o} onChanged={reload} />}
      </AsyncView>
    </PageContainer>
  )
}

function OrderResult({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const api = useApi()
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  // 결제 전 주문에 기한이 있으면 남은 시간을 보여주고, 0 이 되면 서버 결과(만료 취소)를 다시 확인한다.
  const remaining = useCountdown(order.status === 'UNPAID' ? order.expiresAt : null, onChanged)

  // 새 주문서로 만든 주문도 이 목록에 나온다. 진행 중 주문서가 이 주문의 묶음이면 주문서에서 결제하게 한다.
  const needsSheetCheck = order.status === 'UNPAID' && !!order.groupNumber
  const active = useAsync(
    () => needsSheetCheck ? activeCheckout(api) : Promise.resolve(null),
    [api, order.status, order.groupNumber],
  )
  const sheetPath = sheetPathFor(active.data, order.groupNumber)
  // 확인 전·실패 때는 예전 방식 안내를 섣불리 보여 주지 않는다.
  const checking = order.status === 'UNPAID' && !!order.groupNumber && active.loading

  const cancel = async () => {
    if (busy) return
    setBusy(true)
    setActionError(null)
    try {
      await api.orders.cancel(order.orderNumber)
      onChanged()
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : '요청을 처리하지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  const sheetCheckFailed = needsSheetCheck && active.error
  return (
    <>
      <StatusAlert order={order} remaining={remaining} sheetPath={sheetPath} checking={checking} />
      {sheetCheckFailed && (
        <Alert type="warning" title="진행 중 주문서를 확인하지 못했어요">
          새 주문서로 만든 주문이라면 다시 확인한 뒤 주문서에서 결제해 주세요.{' '}
          <Button size="S" variant="secondary" onClick={active.reload}>다시 확인</Button>
        </Alert>
      )}
      {order.status === 'CONFIRMING' && (
        <ResultState
          type="processing"
          title="결제 결과를 확인하고 있어요"
          message="화면을 닫아도 주문 조회에서 결과를 확인할 수 있어요."
          action={
            <Button variant="secondary" onClick={onChanged}>
              결과 다시 확인
            </Button>
          }
        />
      )}
      {actionError && (
        <Alert type="danger" title="처리하지 못했어요">
          {actionError}
        </Alert>
      )}

      <div className={styles.meta}>
        <StatusBadge status={orderBadge(order.status)} />
        <OrderNumber value={order.orderNumber} />
      </div>

      <OrderSummary productName={order.productName} unitPrice={order.unitPrice} quantity={order.quantity} discountAmount={order.discountAmount} payableAmount={order.payableAmount} />

      <dl className={styles.details}>
        <div>
          <dt>주문자</dt>
          <dd>{order.ordererName}</dd>
        </div>
        <div>
          <dt>주문 일시</dt>
          <dd>{formatFullDateTime(order.orderedAt)}</dd>
        </div>
      </dl>

      <div className={styles.actions}>
        {sheetPath ? <ButtonLink size="L" fullWidth to={sheetPath}>주문서에서 결제하기</ButtonLink>
          : order.groupNumber && !checking && (
            <ButtonLink
              size="L"
              fullWidth
              to={`/payment-groups/${encodeURIComponent(order.groupNumber)}`}
            >
              주문 상세 보기
            </ButtonLink>
          )}
        {order.status === 'UNPAID' && !order.groupNumber && (
          <Button size="L" variant="secondary" fullWidth onClick={cancel} disabled={busy}>
            {busy ? '취소 중…' : '주문 취소'}
          </Button>
        )}
        {(order.status === 'FAILED' || order.status === 'CANCELED') && (
          <ButtonLink size="L" fullWidth to="/">
            상품 다시 찾기
          </ButtonLink>
        )}
        {order.status === 'PAID' && (
          <ButtonLink size="L" fullWidth to="/">
            쇼핑 계속하기
          </ButtonLink>
        )}
        {order.status !== 'PAID' && (
          <ButtonLink size="L" variant="secondary" fullWidth to="/">
            쇼핑 계속하기
          </ButtonLink>
        )}
      </div>
      <Link to="/orders/lookup" className={styles.lookup}>
        내 주문 목록
      </Link>
    </>
  )
}

function StatusAlert({ order, remaining, sheetPath, checking }: {
  order: Order
  remaining: number | null
  sheetPath: string | null
  checking: boolean
}) {
  switch (order.status) {
    case 'CANCEL_PENDING':
    case 'COMPENSATION_PENDING':
      return (
        <Alert
          type="info"
          title={
            order.status === 'CANCEL_PENDING'
              ? '주문 취소를 처리하고 있어요'
              : '결제 확인이 늦어 자동 취소하고 있어요'
          }
        >
          취소 결과가 확정되면 주문 상태에 반영돼요.
        </Alert>
      )
    case 'PARTIALLY_REFUNDED':
      return (
        <Alert type="info" title="일부 금액이 환불되었어요">
          환불된 상품과 금액은 주문 상세의 환불 내역에서 확인할 수 있어요.
        </Alert>
      )
    case 'PAID':
      return (
        <Alert type="success" title="결제가 완료되었어요">
          주문 내역에서 결제 결과를 확인할 수 있어요.
        </Alert>
      )
    case 'REFUNDED':
      return <Alert type="info" title="환불이 완료되었어요">이 주문의 환불이 완료되었습니다.</Alert>
    case 'FAILED':
      return (
        <Alert type="danger" title="결제에 실패했어요">
          재고는 복구되었습니다. 이 주문은 다시 결제할 수 없으니 상품 다시 찾기해 주세요.
        </Alert>
      )
    case 'CANCELED':
      return order.cancelReason === 'EXPIRED' ? (
        <Alert type="warning" title="결제 기한이 지나 주문이 취소되었어요">
          결제를 시작하지 않아 자동 취소되었고, 확보했던 재고는 복구되었습니다. 다시 구매하려면 새 주문을 만들어 주세요.
        </Alert>
      ) : (
        <Alert type="info" title="주문이 취소되었어요">
          확보했던 재고는 복구되었습니다.
        </Alert>
      )
    case 'CONFIRMING':
      return (
        <Alert type="info" title="재고는 유지되고 있어요">
          결과가 확정되기 전에는 새로 결제하거나 재고를 되돌리지 않습니다.
        </Alert>
      )
    default:
      if (checking) {
        return (
          <Alert type="info" title="결제 방법을 확인하고 있어요">
            주문서로 결제할 주문인지 확인하고 있어요.
          </Alert>
        )
      }
      return (
        <Alert type="warning" title="아직 결제가 시작되지 않았어요">
          {sheetPath
            ? '주문서에서 결제를 진행해 주세요.'
            : order.groupNumber
              ? '이 주문은 예전 결제 방식이라 결제할 수 없어요. 주문 상세에서 상태를 확인하고 새로 주문해 주세요.'
              : '이 주문은 예전 결제 방식이라 결제할 수 없어요. 주문을 취소하고 새로 주문해 주세요.'}
          {order.expiresAt && remaining !== null && (
            <>
              <br />
              결제 가능 시간 <strong>{formatRemaining(remaining)}</strong> 남음 ({formatFullDateTime(order.expiresAt)}까지). 기한이 지나면 자동 취소돼요.
            </>
          )}
        </Alert>
      )
  }
}
