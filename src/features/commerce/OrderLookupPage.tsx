import { useCallback, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ActivePaymentNotice } from './ActivePaymentGroup'
import { activeCheckout } from './activeCheckout'
import {
  groupOrders,
  itemActions,
  ITEM_STATUS_LABEL,
  sheetOrLegacy,
  type OrderGroup,
} from './orderGroups'
import { OrderItemBlock, OrderItemRow, PendingActions } from './components/OrderItem'
import { useAsync } from '../../hooks/useAsync'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { PagedView } from '../../components/PagedView'
import { Alert, ResultState, Skeleton, Tabs, BADGE_LABEL, orderBadge } from '../../components/ui'
import { autoCancelNote, type SheetItem, type SheetView } from '../../domain/orderSheets'
import { usePaged } from '../../hooks/usePaged'
import { formatOrderDate } from '../../lib/format'
import styles from './OrderLookupPage.module.css'

type ClaimTab = 'all' | 'cancel' | 'refund'
const CLAIM_TABS = [
  { value: 'all', label: '전체' },
  { value: 'cancel', label: '취소' },
  { value: 'refund', label: '환불' },
] as const
const CLAIM_EMPTY: Record<ClaimTab, string> = {
  all: '취소·환불 내역이 없어요',
  cancel: '취소한 주문이 없어요',
  refund: '환불한 주문이 없어요',
}
const CLAIM_ITEM: SheetItem['status'][] = ['CANCELLED', 'REFUNDED', 'PARTIALLY_REFUNDED']
const ATTEMPT: SheetItem['status'][] = ['FAILED', 'EXPIRED']

/** 주문 내역 */
export function OrderLookupPage() {
  return <OrderListView />
}

/** 취소·환불 내역 */
export function OrderClaimsPage() {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: ClaimTab = raw === 'cancel' || raw === 'refund' ? raw : 'all'
  return (
    <OrderListView
      claims={{
        tab,
        setTab: next => setParams(next === 'all' ? {} : { tab: next }, { replace: true }),
      }}
    />
  )
}

function OrderListView({
  claims,
}: {
  claims?: { tab: ClaimTab; setTab: (tab: ClaimTab) => void }
}) {
  const api = useApi()
  const active = useAsync(
    () => (claims ? Promise.resolve(null) : activeCheckout(api)),
    [api, claims ? 1 : 0],
  )
  const orders = usePaged(page => api.orders.list({ page, size: 20 }), [api])
  // shortcut: 주문서 단위 목록 API가 없어 카드마다 주문서를 조회한다.
  // 페이지 경계에서 한 주문서가 둘로 보일 수 있다. Backend 주문서 목록 API가 생기면 교체한다.
  const cache = useRef(new Map<string, Promise<SheetView | null>>())
  const sheetOf = useCallback((groupNumber: string) => {
    let sheet = cache.current.get(groupNumber)
    if (!sheet) {
      const loading = sheetOrLegacy(() => api.orderSheets.get(groupNumber))
      // 404가 아닌 실패는 캐시에 남기지 않는다. 카드는 기본 링크(/order-sheets/{n})와 목록 응답으로 그린다.
      loading.catch(() => {
        if (cache.current.get(groupNumber) === loading) cache.current.delete(groupNumber)
      })
      cache.current.set(groupNumber, sheet = loading)
    }
    return sheet
  }, [api])
  const reload = orders.reload
  const reloadActive = active.reload
  const cancel = useCallback(async (groupNumber: string) => {
    await api.orderSheets.cancel(groupNumber)
    cache.current.delete(groupNumber)
    reload()
    reloadActive()
  }, [api, reload, reloadActive])
  const show = (group: OrderGroup) =>
    !claims
      ? !group.closed
      // shortcut: 처리 중인 환불은 주문 상태를 바꾸지 않아 "환불" 탭에는 환불이 확정된 주문만 보인다.
      // 환불 상태가 목록 응답에 생기면 교체한다.
      : claims.tab === 'cancel'
        ? group.closed
        : claims.tab === 'refund'
          ? group.refunded
          : group.closed || group.refunded
  const empty = claims ? CLAIM_EMPTY[claims.tab] : '주문 내역이 없어요'
  return <PageContainer narrow>
    <h1 className="t-h1">{claims ? '취소·환불 내역' : '주문 내역'}</h1>
    {!claims && <ActivePaymentNotice active={active} />}
    {claims && (
      <Tabs
        aria-label="취소·환불 구분"
        value={claims.tab}
        items={CLAIM_TABS}
        onChange={claims.setTab}
      />
    )}
    <PagedView
      state={orders}
      skeleton={
        <div className={styles.list}>
          <Skeleton height={180} />
          <Skeleton height={180} />
        </div>
      }
      emptyTitle={empty}
    >
      {items => {
        const groups = groupOrders(items).filter(show)
        const none = (
          <ResultState
            type="empty"
            title={empty}
            message={orders.hasNext ? '이전 주문은 더 보기로 확인할 수 있어요.' : undefined}
          />
        )
        // 결제 시도 카드는 주문서를 읽은 뒤에야 숨겨진다. 카드가 모두 숨으면 목록이 비어 CSS(:empty)로 빈 화면을 보인다.
        return groups.length ? (
          <>
            <ul className={styles.list}>
              {groups.map(group => (
                <OrderGroupSection
                  key={group.key}
                  group={group}
                  sheetOf={sheetOf}
                  onCancel={cancel}
                  claims={!!claims}
                />
              ))}
            </ul>
            <div className={styles.whenEmpty}>{none}</div>
          </>
        ) : none
      }}
    </PagedView>
  </PageContainer>
}

function OrderGroupSection({ group, sheetOf, onCancel, claims }: {
  group: OrderGroup
  sheetOf: (groupNumber: string) => Promise<SheetView | null>
  onCancel: (groupNumber: string) => Promise<void>
  claims: boolean
}) {
  const [first] = group.orders
  const detail = useAsync(
    () => (group.groupNumber ? sheetOf(group.groupNumber) : Promise.resolve(null)),
    [sheetOf, group.groupNumber],
  )
  const sheet = detail.data
  // 주문서가 없으면(예전 결제 묶음은 주문서 조회가 404) 예전 주문 결과 화면으로 보낸다. 그 밖의 조회 실패는 기본 링크를 둔다.
  const isLegacyGroup = detail.data === null && !!group.groupNumber
  const path = isLegacyGroup ? `/orders/${encodeURIComponent(first.orderNumber)}` : group.path
  // 결제 시도 실패·기한 만료는 주문이 아니라 보이지 않는다. 돈이 오간 흔적(자동 취소·늦은 승인 환불)이 있으면 "주문 취소"로 남긴다.
  const moneyMoved = !!sheet && (!!sheet.payment.compensation || !!sheet.payment.refundStatus)
  const items = sheet?.order.items.filter(item =>
    !claims || CLAIM_ITEM.includes(item.status) || (moneyMoved && ATTEMPT.includes(item.status)),
  )
  const note = sheet && autoCancelNote(sheet.payment)
  const isLegacyFailure =
    detail.data === null && group.orders.every(order => order.status === 'FAILED')
  if (claims && (items?.length === 0 || isLegacyFailure)) return null
  const isLoading = detail.loading && detail.data === undefined
  return <li className={styles.group}>
    <div className={styles.header}>
      <h2 className={styles.date}>{formatOrderDate(first.orderedAt)}</h2>
      <Link
        to={path}
        className={styles.detail}
        aria-label={`${formatOrderDate(first.orderedAt)} 주문 상세`}
      >
        주문 상세
      </Link>
    </div>
    {isLoading ? (
      <Skeleton height={96} />
    ) : sheet && items ? (
      <>
        {items.map(item => (
          <OrderItemBlock
            key={item.orderItemId}
            status={
              claims && ATTEMPT.includes(item.status) ? '주문 취소' : ITEM_STATUS_LABEL[item.status]
            }
            orderItemId={item.orderItemId}
            productId={item.productId}
            detailPath={path}
            actions={itemActions(item, claims)}
            row={
              <OrderItemRow
                name={item.productName}
                image={item.mainImageUrl}
                options={item.selectedOptions}
                quantity={item.quantity}
                amount={item.payableAmount}
                to={path}
              />
            }
          />
        ))}
        {note && <Alert type="info" title="결제가 확인되지 않아 자동 취소되었어요">{note}</Alert>}
        {sheet.payment.orderStatus === 'PENDING' && (
          <PendingActions
            path={path}
            couponUsed={!!sheet.order.couponId}
            onCancel={() => onCancel(sheet.order.orderNumber)}
          />
        )}
      </>
    ) : (
      // 주문서를 못 읽으면 목록 응답만으로 보여 주고 버튼은 주문 상세에 맡긴다.
      group.orders.map(order => (
        <div key={order.orderNumber} className={styles.fallback}>
          <p className={styles.status}>{BADGE_LABEL[orderBadge(order.status)]}</p>
          <OrderItemRow
            name={order.productName}
            image={null}
            quantity={order.quantity}
            amount={order.payableAmount}
            to={path}
          />
        </div>
      ))
    )}
  </li>
}
