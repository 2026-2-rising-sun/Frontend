import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { PagedView } from '../../components/PagedView'
import { Alert, ButtonLink, ResultState, Skeleton } from '../../components/ui'
import { orderPath, type Order } from '../../domain/orders'
import { usePaged } from '../../hooks/usePaged'
import { formatOrderDate } from '../../lib/format'
import { ActionRow, OrderItemBlock } from './components/OrderItem'
import styles from './OrderLookupPage.module.css'

/** 주문 내역 */
export function OrderLookupPage() {
  return <OrderListView title="주문 내역" empty="주문 내역이 없어요" />
}

/**
 * 취소·환불 내역. 취소한 주문은 서버 목록에 없어 환불한 주문만 보인다.
 * shortcut: 처리 중인 환불은 품목 상태에 나타나지 않아 환불이 끝난 주문만 보인다.
 */
export function OrderClaimsPage() {
  return <OrderListView title="취소·환불 내역" empty="취소·환불 내역이 없어요" show={refunded} />
}
const refunded = (order: Order) => order.items.some(item => item.status === 'REFUNDED' || item.status === 'PARTIALLY_REFUNDED')

function OrderListView({ title, empty, show = () => true }: {
  title: string
  empty: string
  show?: (order: Order) => boolean
}) {
  const api = useApi()
  const state = usePaged(page => api.orders.list({ page, size: 20 }), [api])
  return <PageContainer narrow>
    <h1 className="t-h1">{title}</h1>
    <PagedView
      state={state}
      skeleton={<div className={styles.list}><Skeleton height={180} /><Skeleton height={180} /></div>}
      emptyTitle={empty}
    >
      {items => {
        const orders = items.filter(show)
        return orders.length
          ? <ul className={styles.list}>{orders.map(order => <OrderCard key={order.orderNumber} order={order} />)}</ul>
          : <ResultState type="empty" title={empty} message={state.hasNext ? '이전 주문은 더 보기로 확인할 수 있어요.' : undefined} />
      }}
    </PagedView>
  </PageContainer>
}

function OrderCard({ order }: { order: Order }) {
  const path = orderPath(order.orderNumber); const date = formatOrderDate(order.createdAt)
  return <li className={styles.group}>
    <div className={styles.header}>
      <h2 className={styles.date}>{date}</h2>
      <Link to={path} className={styles.detail} aria-label={`${date} 주문 상세`}>주문 상세</Link>
    </div>
    {order.items.map(item => <OrderItemBlock key={item.orderItemId} order={order} item={item} linked />)}
    {order.paymentUnconfirmed && (
      <Alert type="info" title="결제 결과를 확인하지 못했어요">결제된 금액이 있으면 환불됩니다.</Alert>
    )}
    {order.status === 'PENDING' && <ActionRow><ButtonLink variant="secondary" to={path}>이어서 결제</ButtonLink></ActionRow>}
  </li>
}
