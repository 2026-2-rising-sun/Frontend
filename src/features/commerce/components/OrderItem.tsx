import { useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, ButtonLink, Thumbnail } from '../../../components/ui'
import { formatPrice } from '../../../lib/format'
import type { ItemAction } from '../orderGroups'
import styles from './OrderItem.module.css'

/** 상품행: 썸네일 · 상품명 · "옵션 / N개" · 금액 */
export function OrderItemRow({ name, image, options, quantity, amount, to, note }: {
  name: string
  image: string | null
  options?: string | null
  quantity: number
  amount: number
  to?: string
  /** 금액 아래 작은 표시(예: 쿠폰 적용) */
  note?: string
}) {
  return <div className={styles.row}>
    {/* 상품명이 바로 옆에 글자(또는 링크)로 있어 썸네일은 장식이다. */}
    <Thumbnail src={image} alt="" className={styles.thumb} />
    <div className={styles.text}>
      <p className={styles.name}>{to ? <Link to={to}>{name}</Link> : name}</p>
      <p className={styles.meta}>{options ? `${options} / ` : ''}{quantity}개</p>
      <strong className={styles.price}>{formatPrice(amount)}</strong>
      {note && <span className={styles.note}>{note}</span>}
    </div>
  </div>
}

/** 상품행 아래 같은 너비의 가로 버튼 줄 */
export function ActionRow({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>
}

/** 상태 줄 + 상품행 + 버튼 줄. 버튼 종류는 itemActions가 정한다. */
export function OrderItemBlock({ status, row, actions, productId, detailPath }: {
  status: string
  row: ReactNode
  actions: ItemAction[]
  orderItemId: number
  productId: number
  detailPath: string
}) {
  const buttons = actions.map(action =>
    action === 'cancelDetail' ? (
      <ButtonLink key={action} variant="secondary" to={detailPath}>취소 상세</ButtonLink>
    ) : (
      <ButtonLink key={action} variant="secondary" to={`/products/${productId}`}>재구매</ButtonLink>
    ),
  )
  return <div className={styles.block}>
    <p className={styles.status}>{status}</p>
    {row}
    {buttons.length > 0 && <ActionRow>{buttons}</ActionRow>}
  </div>
}

/** 결제 전 주문서: "이어서 결제" + "주문 취소"(같은 화면 안에서 한 번 더 확인). */
export function PendingActions({ path, onCancel, couponUsed = false }: {
  path: string
  onCancel: () => Promise<void>
  couponUsed?: boolean
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  async function cancel() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      await onCancel()
      setConfirming(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '주문을 취소하지 못했어요. 다시 시도해 주세요.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  return <>
    {confirming ? (
      <div className={styles.confirm} role="region" aria-label="주문 취소 확인">
        <p>이 주문을 취소할까요? 취소한 주문은 되돌릴 수 없어요.</p>
        {couponUsed && <p>사용한 쿠폰은 바로 다시 쓸 수 있어요.</p>}
        <ActionRow>
          <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
            돌아가기
          </Button>
          <Button variant="danger" onClick={() => { void cancel() }} disabled={busy}>
            {busy ? '취소하는 중…' : '주문 취소하기'}
          </Button>
        </ActionRow>
      </div>
    ) : (
      <ActionRow>
        <ButtonLink variant="secondary" to={path}>이어서 결제</ButtonLink>
        <Button variant="secondary" onClick={() => setConfirming(true)}>주문 취소</Button>
      </ActionRow>
    )}
    {error && <Alert type="warning" title="주문을 취소하지 못했어요">{error}</Alert>}
  </>
}
