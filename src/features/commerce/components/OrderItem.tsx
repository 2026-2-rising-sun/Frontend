import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button, ButtonLink, Thumbnail } from '../../../components/ui'
import { optionText, orderItemAmount, orderItemName, orderPath, type Order, type OrderItem } from '../../../domain/orders'
import { refundPath, type Refund } from '../../../domain/refunds'
import { formatPrice } from '../../../lib/format'
import styles from './OrderItem.module.css'

/** 상품행: 썸네일 · 상품명 · "옵션 / N개" · 금액. Catalog에서 상품을 못 읽으면 기본 이미지와 안내 문구로 보여 준다. */
export function OrderItemRow({ item, quantity = item.quantity, amount = orderItemAmount(item), to, showDiscount }: {
  item: OrderItem
  /** 환불 상세처럼 주문과 다른 수량·금액을 보여 줄 때 */
  quantity?: number
  amount?: number
  to?: string
  showDiscount?: boolean
}) {
  const name = orderItemName(item)
  const options = item.product && optionText(item.product.options)
  const isPartlyRefunded = item.status === 'PARTIALLY_REFUNDED' && quantity === item.quantity
  return <div className={styles.row}>
    {/* 상품명이 바로 옆에 글자(또는 링크)로 있어 썸네일은 장식이다. */}
    <Thumbnail src={item.product?.imageUrl ?? null} alt="" className={styles.thumb} />
    <div className={styles.text}>
      <p className={styles.name}>{to ? <Link to={to}>{name}</Link> : name}</p>
      <p className={styles.meta}>
        {options ? `${options} / ` : ''}{quantity}개
        {isPartlyRefunded && ` (${item.refundedQuantity}개 환불)`}
      </p>
      <strong className={styles.price}>{formatPrice(amount)}</strong>
      {showDiscount && item.discountAmount > 0 && <span className={styles.note}>쿠폰 할인 -{formatPrice(item.discountAmount)}</span>}
    </div>
  </div>
}

/** 오른쪽에 모은 작은 버튼 줄 */
export function ActionRow({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>
}

const ITEM_STATUS_LABEL: Record<OrderItem['status'], string> = {
  PENDING: '결제 대기',
  PAID: '결제 완료',
  CANCELLED: '주문 취소',
  PARTIALLY_REFUNDED: '부분 환불',
  REFUNDED: '환불 완료',
}
const REFUND_STATUS = new Set<OrderItem['status']>(['PARTIALLY_REFUNDED', 'REFUNDED'])
/** 결제 전·확인 중·만료는 주문 상태로, 결제한 뒤(환불 포함)는 품목 상태로 보여 준다. */
function statusLabel(order: Order, item: OrderItem) {
  if (order.status === 'PROCESSING') return '결제 확인 중'
  if (order.status === 'EXPIRED') return '기한 만료'
  return ITEM_STATUS_LABEL[item.status]
}

/** 상태 줄 + 상품행 + 버튼 줄. 결제한 주문만 환불·재구매 버튼이 있다. */
export function OrderItemBlock({ order, item, refund, linked, onRefund }: {
  order: Order
  item: OrderItem
  /** 이 품목의 환불(처리 중이거나 가장 최근). 주문 목록에서는 환불 내역을 읽지 않는다. */
  refund?: Refund
  /** 상품명을 주문 상세로 연결한다. */
  linked?: boolean
  /** 있으면 같은 화면에서 환불 신청을 연다. 없으면 주문 상세로 이동해 연다. */
  onRefund?: () => void
}) {
  const path = orderPath(order.orderNumber)
  const refundPending = refund?.status === 'PENDING'
  return <div className={styles.block}>
    <p className={[styles.status, (refundPending || REFUND_STATUS.has(item.status)) && styles.refunded].filter(Boolean).join(' ')}>{refundPending ? '환불 처리 중' : statusLabel(order, item)}</p>
    <OrderItemRow item={item} to={linked ? path : undefined} showDiscount />
    {order.status === 'PAID' && <ActionRow>
      {item.refundableQuantity >= 1 && (onRefund
        ? <Button size="S" variant="secondary" onClick={onRefund}>환불 신청</Button>
        : <ButtonLink size="S" variant="secondary" to={`${path}?refund=${item.orderItemId}`}>환불 신청</ButtonLink>)}
      {refund && <ButtonLink size="S" variant="secondary" to={refundPath(order.orderNumber, refund.requestId)}>환불 상세</ButtonLink>}
      <ButtonLink size="S" variant="secondary" to={`/products/${encodeURIComponent(item.productId)}`}>재구매</ButtonLink>
    </ActionRow>}
  </div>
}
