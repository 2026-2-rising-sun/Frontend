import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, Skeleton } from '../../components/ui'
import { isApiError } from '../../domain/errors'
import {
  orderPath,
  selectAuthentication,
  type Order,
  type OrderItemInput,
  type OrderStatus,
} from '../../domain/orders'
import { useSession } from '../auth/useSession'
import { OrderReceipt } from './components/OrderReceipt'
import { OrderDetail } from './OrderDetail'
import { OrderForm } from './OrderForm'
import { PaymentAuthenticationContext } from './PaymentAuthenticationContext'
import { approveAuthenticatedPayment, forgetApproval } from './sheetApproval'
import { savedApproval, saveApproval } from './sheetRecovery'
import { startOrder } from './startOrder'
import styles from './OrderSheetPage.module.css'

const POLL_INTERVAL = 2000
/** 계약: 결제 확인 중이면 최대 5분 동안 주문을 다시 조회한다. */
const POLL_LIMIT = 5 * 60 * 1000
const isExpiredPending = (order: Order) =>
  order.status === 'PENDING' && !!order.expiresAt && Date.parse(order.expiresAt) <= Date.now()
/** 서버가 곧 바꿀 상태. 바뀔 때까지 다시 조회한다. */
const isSettling = (order: Order) => order.status === 'PROCESSING' || isExpiredPending(order)

export function OrderSheetPage() {
  const { orderNumber = '' } = useParams(); const session = useSession()
  return <SheetScope key={`${session?.memberId}:${orderNumber}`} number={orderNumber} />
}

interface Declined { message: string | null }

function SheetScope({ number }: { number: string }) {
  const api = useApi(); const navigate = useNavigate(); const location = useLocation()
  const member = useSession()?.memberId
  const authentications = useContext(PaymentAuthenticationContext)
  const [order, setOrder] = useState<Order | null>(null)
  const [error, setError] = useState(''); const [loadError, setLoadError] = useState('')
  const [declined, setDeclined] = useState<Declined | null>(() =>
    location.state?.declined ? { message: location.state.declineMessage ?? null } : null)
  // 조회가 끝날 때까지 입력을 막아 옛 금액으로 결제하거나 바꾸지 않게 한다.
  const [busy, setBusy] = useState(true); const inFlight = useRef(false)
  const [round, setRound] = useState(0); const [paused, setPaused] = useState(false)
  const reload = useCallback(() => { setPaused(false); setRound(n => n + 1) }, [])
  const mounted = useRef(true); const authenticationRequest = useRef<AbortController | null>(null)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; authenticationRequest.current?.abort() } }, [])

  // 결제 직후(이 화면에서 결제 전 상태를 본 뒤 결제 완료가 되었거나, 결제창 복귀에서 ?completed=1로 들어옴)에만 완료 화면을 보인다.
  // 주소에 남겨야 새로고침해도 같은 화면이고, "주문 상세 보기"(쿼리 없는 같은 주소)로 상세 화면이 된다.
  const [params, setParams] = useSearchParams()
  const completed = params.get('completed') === '1'
  const sawUnpaid = useRef(false)
  useEffect(() => {
    if (!order) return
    if (order.status !== 'PAID') sawUnpaid.current = true
    else if (sawUnpaid.current) {
      sawUnpaid.current = false
      window.dispatchEvent(new Event('cart-changed'))
      setParams(old => {
        const next = new URLSearchParams(old)
        next.set('completed', '1')
        return next
      }, { replace: true })
    }
  }, [order, setParams])

  useEffect(() => {
    let disposed = false; let timer: ReturnType<typeof setTimeout> | undefined
    const startedAt = Date.now()
    async function load() {
      let again: boolean
      try {
        const next = await api.orders.get(number)
        if (disposed) return
        setOrder(next); setLoadError('')
        // 진행 중인 결제 요청이 있으면 그 응답이 판단한다(요청 전 조회 응답으로 새 인증을 지우지 않는다).
        if (member && !inFlight.current && next.status !== 'PENDING' && next.status !== 'PROCESSING') forgetApproval(member, number)
        again = isSettling(next)
      } catch (cause) {
        if (disposed) return
        setLoadError(cause instanceof Error ? cause.message : '최신 상태를 확인하지 못했어요.')
        // 결제 대기 주문을 바꾼 응답을 잃으면 이전 번호는 없어진다. 이전 주문서를 남기면 결제할 수 없는 화면에 갇힌다.
        if (isApiError(cause) && cause.code === 'NOT_FOUND' && !inFlight.current) {
          setOrder(null); setError('')
          if (member) forgetApproval(member, number)
        }
        again = isApiError(cause) && (cause.code === 'NETWORK' || cause.code === 'SERVICE_UNAVAILABLE')
      }
      if (!inFlight.current) setBusy(false)
      if (!again) return
      if (Date.now() - startedAt < POLL_LIMIT) timer = setTimeout(() => { void load() }, POLL_INTERVAL)
      else setPaused(true)
    }
    void load()
    return () => { disposed = true; if (timer) clearTimeout(timer) }
  }, [api, number, member, round])

  /** 요청 하나를 실행한다. 실패해도 서버에는 반영됐을 수 있어 끝나면 주문을 다시 조회한다. 새 주문번호로 옮겼으면 조회하지 않는다. */
  async function run(action: (current: Order, member: string) => Promise<void | 'moved'>) {
    if (inFlight.current || !member || !order) return
    inFlight.current = true; setBusy(true); setError('')
    let moved = false
    try { moved = await action(order, member) === 'moved' }
    catch (cause) { setError(cause instanceof Error ? cause.message : '결제 결과를 확인하지 못했어요.') }
    finally { inFlight.current = false; if (!moved) reload() }
  }

  const changeItems = (items: OrderItemInput[]) => run(async (_, member) => {
    const next = await api.orders.changeItems(number, items)
    if (next.orderNumber === number) { setOrder(next); return }
    // 결제 대기 주문을 바꾸면 주문번호가 새로 나온다. 이전 번호의 결제 정보는 더 쓸 수 없다.
    forgetApproval(member, number)
    if (mounted.current) navigate(orderPath(next.orderNumber), { replace: true })
    return 'moved'
  })

  const approve = async (member: string, payment: Parameters<typeof saveApproval>[2] & object, signal?: AbortSignal) => {
    const result = await approveAuthenticatedPayment(api.orders, member, number, payment, signal)
    if (result.status === 'PENDING' || result.status === 'EXPIRED') setDeclined({ message: result.declineMessage })
  }

  const pay = () => run(async (current, member) => {
    setDeclined(null)
    const amount = current.paymentAmount
    const { paymentWindow } = await api.orders.checkout(number, amount)
    if (!paymentWindow || !mounted.current) return
    const selected = selectAuthentication(paymentWindow, amount, authentications)
    if ('error' in selected) throw new Error(selected.error)
    reload() // 결제 대기로 바뀐 상태와 남은 시간을 결제창 뒤에 보여 준다.
    authenticationRequest.current = new AbortController()
    const { signal } = authenticationRequest.current
    const payment = await selected.authentication.authenticate({
      signal,
      orderNumber: number,
      pgOrderId: paymentWindow.pgOrderId,
      amount,
      pgProvider: selected.pgProvider,
    })
    if (!payment) { setError('결제를 취소했어요.'); return }
    if (payment.pgOrderId !== paymentWindow.pgOrderId || payment.amount !== amount || !payment.paymentKey) throw new Error('결제 금액이 주문 금액과 달라요. 다시 결제해 주세요.')
    saveApproval(member, number, payment)
    if (mounted.current) await approve(member, payment, signal)
  })

  const retryApproval = () => run(async (_, member) => {
    const payment = savedApproval(member, number)
    if (!payment) throw new Error('결제 결과를 확인하지 못했어요.')
    await approve(member, payment)
  })

  // 기한이 지난 주문은 되살리지 않고 같은 상품으로 새 주문을 만든다. 쿠폰은 새 주문서에서 다시 고른다.
  const reorder = () => run(async (current, member) => {
    const next = await startOrder(api, member, `reorder:${number}`, () => ({
      cartOrder: false,
      items: current.items.map(({ skuId, productVersion, quantity }) => ({ skuId, productVersion, quantity })),
    }))
    if (mounted.current) navigate(orderPath(next), { replace: true })
    return 'moved'
  })

  const warning = error || loadError
  if (order?.status === 'PAID') return <OrderDetail order={order} completed={completed} warning={warning} reload={reload} />
  const editable = order?.status === 'DRAFT' || order?.status === 'PENDING'
  const saved = member && order?.status === 'PENDING' ? savedApproval(member, number) : null
  const canRetry = !!order && saved?.amount === order.paymentAmount
  return <PageContainer>
    <h1 className="t-h1">{!order || editable ? '주문/결제' : '주문 상세'}</h1>
    {warning && <Alert type="warning" title={warning} />}
    {!order && !loadError && <Skeleton height={320} radius={14} />}
    {order && editable && <>
      {declined && (
        <Alert type="warning" title="결제가 거절됐어요. 다시 결제해 주세요.">
          {declined.message}
        </Alert>
      )}
      <OrderForm
        order={order}
        busy={busy}
        ready={!!authentications?.TOSS}
        canRetryApproval={canRetry}
        onChange={changeItems}
        onPay={pay}
        onRetryApproval={retryApproval}
        onElapsed={reload}
      />
    </>}
    {order && !editable && <>
      <StatusNotice order={order} />
      {order.status === 'EXPIRED' && declined?.message && <Alert type="warning" title="결제가 승인되지 않았어요">{declined.message}</Alert>}
      <OrderReceipt order={order} />
      {order.status === 'EXPIRED' && <Button disabled={busy} onClick={() => { void reorder() }}>다시 주문하기</Button>}
    </>}
    {paused && <p>결제 결과 확인이 늦어지고 있어요. 잠시 뒤 다시 확인해 주세요.</p>}
    <div className={styles.actions}>
    {(!order || (warning && !canRetry) || paused || isSettling(order)) && (
      <Button variant="secondary" disabled={busy} onClick={() => { setError(''); reload() }}>다시 확인</Button>
    )}
    {(!order || !editable) && <>
      <ButtonLink variant="secondary" to="/cart">장바구니</ButtonLink>
      <ButtonLink variant="secondary" to="/orders/lookup">주문 내역</ButtonLink>
    </>}
    </div>
  </PageContainer>
}

const CLOSED_NOTICE: Partial<Record<OrderStatus, { title: string; message: string }>> = {
  PROCESSING: { title: '결제 결과를 확인하고 있어요', message: '결과가 나오기 전에는 다시 결제하지 마세요.' },
  EXPIRED: { title: '주문 기한이 지났어요', message: '' },
  CANCELLED: { title: '주문이 취소되었어요', message: '' },
}
function StatusNotice({ order }: { order: Order }) {
  const notice = CLOSED_NOTICE[order.status]
  if (!notice) return null
  return <Alert type="info" title={notice.title}>
    {order.paymentUnconfirmed ? '결제 결과를 확인하지 못했어요. 결제된 금액이 있으면 환불해 드려요.' : notice.message}
  </Alert>
}
