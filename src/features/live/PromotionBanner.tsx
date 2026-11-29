import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useSession } from '../auth/useSession'
import type { PublicPromotion } from '../../domain/promotions'
import { useApi } from '../../app/apiContext'
import { Alert, Button } from '../../components/ui'
import { promotionCouponId, visiblePromotions } from '../../domain/promotions'
import { loadDismissedPromotions, onceVisible, reportInteraction, saveDismissedPromotions } from './interactions'
import type { LiveStatus } from '../../domain/types'
import { useAsync } from '../../hooks/useAsync'
import styles from './promotions.module.css'
export function PromotionBanner({ liveId, status, refreshKey = 0 }: { liveId: string; status: LiveStatus; refreshKey?: number }) {
  const api = useApi()
  const promotions = useAsync(() => api.promotions.publicList(liveId), [api, liveId, status, refreshKey])
  const [now, setNow] = useState(() => Date.now())
  const [dismissed, setDismissed] = useState(() => loadDismissedPromotions(liveId))
  useEffect(() => {
    if (status !== 'LIVE') return
    const clock = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(clock)
  }, [status])
  if (status !== 'LIVE') return null
  const items = visiblePromotions((promotions.data ?? []).filter(item => item.broadcastId === liveId && !dismissed.includes(item.id)), now)
  function dismiss(item: PublicPromotion) {
    reportInteraction(api, liveId, { type: 'PROMOTION_CLOSE', promotionId: Number(item.id) })
    const next = [...dismissed, item.id]
    setDismissed(next)
    saveDismissedPromotions(liveId, next)
  }
  return <section aria-label="방송 이벤트" className={styles.list}>
    {promotions.error && <Alert type="warning" title="방송 이벤트를 갱신하지 못했어요"><Button size="S" variant="secondary" onClick={promotions.reload}>다시 시도</Button></Alert>}
    {items.map(item => <PromotionCard key={item.id} promotion={item} onClose={() => dismiss(item)} />)}
  </section>
}

function PromotionCard({ promotion: item, onClose }: { promotion: PublicPromotion; onClose: () => void }) {
  const api = useApi()
  const session = useSession()
  const ref = useRef<HTMLDivElement>(null)
  const promotionId = Number(item.id)
  // 노출은 카드가 처음 절반 이상 보일 때 마운트당 한 번만 보낸다.
  useEffect(() => onceVisible(ref.current, () => reportInteraction(api, item.broadcastId, { type: 'PROMOTION_IMPRESSION', promotionId })), [api, item.broadcastId, promotionId])
  return <div ref={ref} className={`${styles.card} ${styles.unread}`} role="status">
    <div className={styles.row}>
      <strong>방송 중 이벤트 · {item.title}</strong>
      <Button size="S" variant="secondary" aria-label={`${item.title} 이벤트 닫기`} onClick={onClose}>✕</Button>
    </div>
    {item.type === 'COUPON_DROP' && <PromotionCouponClaim key={`${item.id}:${session?.memberId}`} promotion={item} />}
    {item.closesAt && <p className={styles.meta}><time dateTime={item.closesAt}>{new Date(item.closesAt).toLocaleTimeString('ko-KR')}</time>까지 진행해요.</p>}
  </div>
}

function PromotionCouponClaim({ promotion }: { promotion: PublicPromotion }) {
  const api = useApi()
  const session = useSession()
  const location = useLocation()
  const couponId = promotionCouponId(promotion)
  const [busy, setBusy] = useState(false)
  const [received, setReceived] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  async function claim() {
    if (!session || !couponId || lock.current || received) return
    reportInteraction(api, promotion.broadcastId, { type: 'PROMOTION_CLICK', promotionId: Number(promotion.id) })
    lock.current = true; setBusy(true); setError('')
    try { await api.promotions.claim(promotion.broadcastId, promotion.id); setReceived(true) }
    catch (cause) { setError(cause instanceof Error ? cause.message : '쿠폰을 받지 못했어요.') }
    finally { lock.current = false; setBusy(false) }
  }
  if (!couponId) return <p className={styles.meta}>쿠폰 정보를 확인할 수 없어요.</p>
  if (!session) return <Link to="/login" state={{ from: location.pathname + location.search }} onClick={() => reportInteraction(api, promotion.broadcastId, { type: 'PROMOTION_CLICK', promotionId: Number(promotion.id) })}>로그인하고 쿠폰 받기</Link>
  return <div className={styles.list}>
    <Button size="S" disabled={busy || received} onClick={() => void claim()}>{received ? '쿠폰 받기 완료' : busy ? '받는 중…' : '쿠폰 받기'}</Button>
    {received && <p role="status">쿠폰을 받았어요. <Link to="/coupons">내 쿠폰 확인</Link></p>}
    {error && <Alert type="warning" title="쿠폰을 받지 못했어요">{error}</Alert>}
  </div>
}
