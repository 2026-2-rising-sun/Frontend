import { activeCheckout } from './activeCheckout'
import { useApi } from '../../app/apiContext'
import { Alert, Button, ButtonLink, Skeleton } from '../../components/ui'
import { ActionRow, OrderItemRow, PendingActions } from './components/OrderItem'
import { useAsync, type AsyncState } from '../../hooks/useAsync'
export function ActivePaymentGroup() {
  const api = useApi()
  return <ActivePaymentNotice active={useAsync(() => activeCheckout(api), [api])} />
}
/** 이미 조회한 진행 중 결제 경로로 안내한다(같은 화면에서 한 번만 조회할 때). */
export function ActivePaymentNotice({ active }: { active: AsyncState<string | null> }) {
  if (active.error)
    return (
      <Alert type="warning" title="진행 중인 결제를 확인하지 못했어요">
        <Button variant="secondary" onClick={active.reload}>
          다시 확인
        </Button>
      </Alert>
    )
  if (!active.data) return null
  // Alert에 액션 슬롯이 없어 판매자 ActionAlert처럼 본문 아래 줄에 버튼을 둔다.
  return (
    <Alert type="info" title="결제 중인 주문이 있어요">
      장바구니는 계속 수정할 수 있어요. 새 주문을 만들기 전에 진행 중인 결제를 완료하거나 취소해
      주세요.
      <div style={{ marginTop: 8 }}>
        <ButtonLink size="S" to={active.data}>
          이어서 결제하기
        </ButtonLink>
      </div>
    </Alert>
  )
}

/** 마이페이지의 진행 중 주문 현황. 구매자당 진행 중 주문서는 1건이다. */
export function ActiveOrderSummary() {
  const api = useApi()
  const active = useAsync(() => api.orderSheets.active(), [api])
  const hasLoadError = active.error && !active.data
  if (hasLoadError) {
    return (
      <Alert type="warning" title="진행 중인 주문을 확인하지 못했어요">
        <Button size="S" variant="secondary" onClick={active.reload}>
          다시 확인
        </Button>
      </Alert>
    )
  }
  if (active.data === undefined) return <Skeleton height={96} />
  if (!active.data) return <p className="t-body-md">진행 중인 주문이 없어요.</p>
  const { order, payment } = active.data
  const [first] = order.items
  const more = order.items.length - 1
  const path = `/order-sheets/${encodeURIComponent(order.orderNumber)}`
  const pending = payment.orderStatus === 'PENDING'
  return (
    <>
      <p className="t-label-lg">{pending ? '결제 대기' : '결제 확인 중'}</p>
      {first && (
        <OrderItemRow
          name={more > 0 ? `${first.productName} 외 ${more}건` : first.productName}
          image={first.mainImageUrl}
          options={first.selectedOptions}
          quantity={first.quantity}
          amount={order.payableAmount}
        />
      )}
      {pending ? (
        <PendingActions
          path={path}
          couponUsed={!!order.couponId}
          onCancel={async () => {
            await api.orderSheets.cancel(order.orderNumber)
            active.reload()
          }}
        />
      ) : (
        <ActionRow>
          <ButtonLink variant="secondary" to={path}>
            결제 상태 보기
          </ButtonLink>
        </ActionRow>
      )}
    </>
  )
}
