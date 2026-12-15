import { isApiError } from '../../domain/errors'
import type { SheetItem, SheetView } from '../../domain/orderSheets'
import type { Order, OrderStatus } from '../../domain/types'

/** 주문 내역 카드 한 장. 같은 주문서(groupNumber)의 상품 주문을 묶는다. */
export interface OrderGroup {
  key: string
  groupNumber: string | null
  orders: Order[]
  /** 모든 상품 주문이 실패·취소(만료 포함)면 주문 내역에서 빼고 취소·환불 내역 "취소" 탭으로 보낸다. */
  closed: boolean
  /** 환불이 확정된 상품 주문이 있다(처리 중 환불은 주문 상태를 바꾸지 않아 여기 잡히지 않는다). */
  refunded: boolean
  path: string
}

// mappers.ts가 Backend의 CANCELLED·EXPIRED를 모두 CANCELED로 바꾼다.
const CLOSED: OrderStatus[] = ['FAILED', 'CANCELED']

/** 목록 순서(첫 등장 순)를 지키며 묶는다. groupNumber가 없으면 상품 주문 1건이 카드 1장이다. */
export function groupOrders(orders: Order[]): OrderGroup[] {
  const groups = new Map<string, Order[]>()
  for (const order of orders) {
    const key = order.groupNumber || order.orderNumber
    groups.set(key, [...(groups.get(key) ?? []), order])
  }
  return [...groups].map(([key, items]) => {
    const groupNumber = items[0].groupNumber || null
    return {
      key,
      groupNumber,
      orders: items,
      closed: items.every(order => CLOSED.includes(order.status)),
      refunded: items.some(order =>
        order.status === 'REFUNDED' || order.status === 'PARTIALLY_REFUNDED',
      ),
      path: groupNumber
        ? `/order-sheets/${encodeURIComponent(groupNumber)}`
        : `/orders/${encodeURIComponent(key)}`,
    }
  })
}

/** 카드의 주문서 조회. 404(예전 결제 묶음은 주문서가 없다)만 null로 확정하고, 그 밖의 오류는 다시 던져 재시도할 수 있게 한다. */
export async function sheetOrLegacy(get: () => Promise<SheetView>): Promise<SheetView | null> {
  try {
    return await get()
  } catch (cause) {
    if (isApiError(cause) && cause.code === 'NOT_FOUND') return null
    throw cause
  }
}

export const ITEM_STATUS_LABEL: Record<SheetItem['status'], string> = {
  PENDING_PAYMENT: '결제 대기',
  PAYMENT_CONFIRMING: '결제 확인 중',
  PAID: '결제 완료',
  CANCEL_PENDING: '취소 처리 중',
  PARTIALLY_REFUNDED: '부분 환불',
  REFUNDED: '환불 완료',
  FAILED: '결제 실패',
  EXPIRED: '기한 만료',
  CANCELLED: '주문 취소',
  COMPENSATION_PENDING: '취소 처리 중',
}

export type ItemAction = 'cancelDetail' | 'rebuy'
const ENDED: SheetItem['status'][] = ['FAILED', 'EXPIRED', 'CANCELLED']
const BEFORE_PAYMENT: SheetItem['status'][] = [
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMING',
  'CANCEL_PENDING',
  'COMPENSATION_PENDING',
]

/**
 * 상품행 아래 버튼. 상품 상태마다 하나의 흐름이다.
 * 결제 전 주문은 주문서 단위 버튼(이어서 결제·주문 취소)이 맡아 여기서는 버튼이 없다.
 * claims: 취소·환불 내역 화면. 끝난 주문에 "취소 상세"를 붙인다.
 */
export function itemActions(item: Pick<SheetItem, 'status'>, claims = false): ItemAction[] {
  if (ENDED.includes(item.status)) return claims ? ['cancelDetail', 'rebuy'] : ['rebuy']
  if (BEFORE_PAYMENT.includes(item.status)) return []
  return ['rebuy']
}
