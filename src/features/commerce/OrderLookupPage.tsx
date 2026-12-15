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
import type { Api } from '../../domain/ports'
import { autoCancelNote, type SheetItem, type SheetView } from '../../domain/orderSheets'
import type { RefundableTarget } from '../../domain/refunds'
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
const SETTLED = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED']

/** 카드 한 장을 그리는 데 필요한 주문서 정보. 주문서가 없으면(예전 결제 묶음 404) null, 그 밖의 실패는 던진다. */
interface GroupDetail { sheet: SheetView; targets: RefundableTarget[] | null }
async function loadGroup(api: Api, groupNumber: string): Promise<GroupDetail | null> {
  const sheet = await sheetOrLegacy(() => api.orderSheets.get(groupNumber))
  if (!sheet) return null
  // 환불 버튼 판단은 결제가 끝난 주문서만 필요하다.
  const targets = SETTLED.includes(sheet.payment.orderStatus)
    ? await api.refunds.targets(groupNumber).catch(() => null)
    : null
  return { sheet, targets }
}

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
  // shortcut: 주문서 단위 목록 API가 없어 카드마다 주문서를 조회한다(결제가 끝난 주문서는 환불 대상도 1번 더).
  // 페이지 경계에서 한 주문서가 둘로 보일 수 있다. Backend 주문서 목록 API가 생기면 교체한다.
  const cache = useRef(new Map<string, Promise<GroupDetail | null>>())
  const detailOf = useCallback((groupNumber: string) => {
    let detail = cache.current.get(groupNumber)
    if (!detail) {
      const loading = loadGroup(api, groupNumber)
      // 404가 아닌 실패는 캐시에 남기지 않는다. 카드는 기본 링크(/order-sheets/{n})와 목록 응답으로 그린다.
      loading.catch(() => {
        if (cache.current.get(groupNumber) === loading) cache.current.delete(groupNumber)
      })
      cache.current.set(groupNumber, detail = loading)
    }
    return detail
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
                  detailOf={detailOf}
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

function OrderGroupSection({ group, detailOf, onCancel, claims }: {
  group: OrderGroup
  detailOf: (groupNumber: string) => Promise<GroupDetail | null>
  onCancel: (groupNumber: string) => Promise<void>
  claims: boolean
}) {
  const [first] = group.orders
  const detail = useAsync(
    () => (group.groupNumber ? detailOf(group.groupNumber) : Promise.resolve(null)),
    [detailOf, group.groupNumber],
  )
  const sheet = detail.data?.sheet
  const targets = detail.data?.targets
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
        {items.map(item => {
          const target = targets?.find(row => row.orderId === String(item.orderItemId))
          // 목록에서는 환불 이력을 부르지 않아 hasRefund를 모른다(false). 환불 상세는 주문 상세로 보낸다.
          return (
            <OrderItemBlock
              key={item.orderItemId}
              status={
                claims && ATTEMPT.includes(item.status) ? '주문 취소' : ITEM_STATUS_LABEL[item.status]
              }
              orderItemId={item.orderItemId}
              productId={item.productId}
              detailPath={path}
              actions={itemActions(item, target, false, claims)}
              row={
                <OrderItemRow
                  name={item.productName}
                  image={item.mainImageUrl}
                  options={item.selectedOptions}
                  quantity={item.quantity}
                  refundedQuantity={target?.succeededQuantity}
                  amount={item.payableAmount}
                  to={path}
                />
              }
            />
          )
        })}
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
