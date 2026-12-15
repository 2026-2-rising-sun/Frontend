import { recentSheet } from './sheetRecovery'
import { useSession } from '../auth/useSession'
import { ActivePaymentNotice } from './ActivePaymentGroup'
import { activeCheckout, sheetPathFor } from './activeCheckout'
import { useAsync } from '../../hooks/useAsync'
import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { PagedView } from '../../components/PagedView'
import { Skeleton, StatusBadge, orderBadge } from '../../components/ui'
import { usePaged } from '../../hooks/usePaged'
import { formatPrice, formatFullDateTime } from '../../lib/format'
import styles from './OrderLookupPage.module.css'
export function OrderLookupPage() {
  const api = useApi(); const session = useSession()
  const recent = session ? recentSheet(session.memberId) : null
  // 진행 중 결제는 화면에서 한 번만 조회한다. 새 주문서 주문도 묶음 번호(=주문서 번호)로 나오지만 결제 묶음 조회는 404다.
  const active = useAsync(() => activeCheckout(api), [api])
  const orders = usePaged(page => api.orders.list({ page, size: 20 }), [api])
  return <PageContainer narrow>
    <h1 className="t-h1">내 주문</h1>
    <ActivePaymentNotice active={active} />
    {recent && <p><Link to={`/order-sheets/${encodeURIComponent(recent)}`}>최근 새 주문서 확인</Link></p>}
    <PagedView state={orders} skeleton={<Skeleton height={200} />} emptyTitle="주문 내역이 없어요">
      {items => items.map(order => {
        const sheet = sheetPathFor(active.data, order.groupNumber)
        const checking = order.status === 'UNPAID' && active.loading
        return <section key={order.orderNumber} className={styles.card}>
        <StatusBadge status={orderBadge(order.status)} /><Link to={`/orders/${encodeURIComponent(order.orderNumber)}`}>{order.productName}</Link>
        {sheet ? <Link to={sheet}>주문서에서 결제하기</Link>
          : order.groupNumber && !checking && (
            <Link to={`/payment-groups/${encodeURIComponent(order.groupNumber)}`}>통합 결제 결과 확인</Link>
          )}
        <p>{order.quantity}개 · {formatPrice(order.payableAmount)}</p><p className="t-caption">{formatFullDateTime(order.orderedAt)}</p>
        </section>
      })}
    </PagedView>
  </PageContainer>
}
