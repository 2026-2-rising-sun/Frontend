import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { PagedView } from '../../components/PagedView'
import { ButtonLink, ResultState, Skeleton } from '../../components/ui'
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
  return <PageContainer>
    <h1 className="t-h1">{title}</h1>
    <PagedView
      state={state}
      skeleton={<div className={styles.list}><Skeleton height={180} /><Skeleton height={180} /></div>}
      emptyTitle={empty}
      emptyAction={<ButtonLink to="/">쇼핑하러 가기</ButtonLink>}
    >
      {items => {
        const orders = items.filter(show)
        return orders.length
          ? <ul className={styles.list}>{orders.map(order => <OrderCard key={order.orderNumber} order={order} />)}</ul>
          : <ResultState type="empty" title={empty} />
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
    {order.items.map(item => <div key={item.orderItemId} className={styles.item}><OrderItemBlock order={order} item={item} linked /></div>)}
    {order.paymentUnconfirmed && (
      <p className={styles.note}>결제된 금액이 있으면 환불해 드려요.</p>
    )}
    {order.status === 'PENDING' && <div className={styles.item}><ActionRow><ButtonLink size="S" to={path}>이어서 결제</ButtonLink></ActionRow></div>}
  </li>
}
