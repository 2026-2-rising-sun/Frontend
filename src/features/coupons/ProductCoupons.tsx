import { useRef, useState } from 'react'
import { useApi } from '../../app/apiContext'
import { useSession } from '../auth/useSession'
import { useAsync } from '../../hooks/useAsync'
import { Alert, Button, ButtonLink } from '../../components/ui'
import type { MemberCoupon, ProductCoupon } from '../../domain/coupons'
import { claimMessage, couponStatusLabel } from '../../domain/coupons'
import { isApiError } from '../../domain/errors'
import { formatFullDateTime, formatPrice } from '../../lib/format'
import { useCouponClock } from './useCouponClock'
import styles from './ProductCoupons.module.css'

/** 상품 쿠폰. 쿠폰마다 한 줄로 보이고, 쿠폰이 없으면 구역을 숨긴다. */
export function ProductCoupons({ productId, price, skuIds }: { productId: string; price: number; skuIds: string[] }) {
  const session = useSession()
  return <ProductCouponScope key={`${productId}:${session?.memberId ?? 'guest'}`} productId={productId} price={price} skuIds={skuIds} memberId={session?.memberId} />
}

function ProductCouponScope({ productId, price, skuIds, memberId }: { productId: string; price: number; skuIds: string[]; memberId?: string }) {
  const api = useApi()
  const data = useAsync(() => api.coupons.product(productId), [api, productId])
  // 다시 조회해 목록이 바뀌어도 받지 못한 이유는 남긴다.
  const [error, setError] = useState('')
  if (!data.error && !data.data?.length && !error) return null
  return <section className={styles.stack} aria-label="상품 쿠폰">
    {error && <Alert type="warning" title={error} />}
    {data.error ? <Alert type="warning" title="쿠폰을 불러오지 못했어요"><Button variant="secondary" size="S" onClick={data.reload} disabled={data.loading}>다시 시도</Button></Alert>
      : !!data.data?.length && <CouponBenefits key={data.data.map(c => c.couponId).join(':')} coupons={data.data} productId={productId} price={price} skuIds={skuIds} memberId={memberId} refreshing={data.loading} onError={setError} onStale={data.reload} />}
  </section>
}

function CouponBenefits({ coupons, productId, price, skuIds, memberId, refreshing, onError, onStale }: { coupons: ProductCoupon[]; productId: string; price: number; skuIds: string[]; memberId?: string; refreshing: boolean; onError: (message: string) => void; onStale: () => void }) {
  const api = useApi()
  const mine = useAsync(async () => {
    if (!memberId) return []
    const remaining = new Set(coupons.map(c => c.couponId))
    const matches: MemberCoupon[] = []
    // 첫 페이지에서 찾지 못한 쿠폰을 미보유로 잘못 표시하지 않는다.
    for (let page = 0; ; page++) {
      const items = await api.coupons.mine(page)
      for (const item of items) if (remaining.delete(item.couponId)) matches.push(item)
      if (!remaining.size || items.length < 20) return matches
    }
  }, [api, memberId])
  const [received, setReceived] = useState<MemberCoupon[]>([])
  // 접수한 쿠폰은 발급되기 전까지 내 쿠폰에 없다. 그동안 다시 누르지 않게 한다.
  const [requested, setRequested] = useState<string[]>([])
  const [busy, setBusy] = useState('')
  const lock = useRef(false)
  const [message, setMessage] = useState('')
  const now = useCouponClock([...coupons.flatMap(c => [c.startsAt, c.endsAt, c.expiresAt]), ...(mine.data ?? []).map(c => c.expiresAt), ...received.map(c => c.expiresAt)])
  const owned = new Map([...(mine.data ?? []), ...received].map(c => [c.couponId, c]))

  function reloadOwned() { setReceived([]); mine.reload() }

  async function claim(id: string) {
    if (lock.current || mine.loading || mine.error || refreshing || owned.has(id) || requested.includes(id)) return
    lock.current = true; setBusy(id); setMessage(''); onError('')
    try {
      const result = await api.coupons.claim(id)
      if ('skuIds' in result) setReceived(previous => [...previous, result])
      else { setRequested(previous => [...previous, id]); mine.reload() }
      setMessage(claimMessage(result))
    } catch (e) {
      onError(e instanceof Error ? e.message : '쿠폰을 받지 못했어요.')
      if (isApiError(e) && e.code === 'COUPON_NOT_CLAIMABLE') onStale()
      reloadOwned()
    } finally { lock.current = false; setBusy('') }
  }

  return <>
    {message && <p className={styles.done} role="status">{message}</p>}
    {memberId && mine.error && <Alert type="warning" title="받은 쿠폰을 확인하지 못했어요"><Button variant="secondary" size="S" onClick={reloadOwned} disabled={mine.loading}>다시 확인</Button></Alert>}
    {coupons.map(coupon => {
      const memberCoupon = owned.get(coupon.couponId)
      const status = memberCoupon && (Date.parse(memberCoupon.expiresAt) <= now ? 'EXPIRED' : memberCoupon.status)
      const issuance = Date.parse(coupon.expiresAt) <= now ? '기간 만료'
        : Date.parse(coupon.endsAt) <= now ? '받기 종료'
        : Date.parse(coupon.startsAt) > now ? '발급 예정'
        : coupon.soldOut ? '수량 소진' : null
      const discount = memberCoupon?.fixedDiscount ?? coupon.fixedDiscount
      const checking = !!memberId && (mine.loading || refreshing)
      const usable = memberCoupon ? status === 'AVAILABLE' : !issuance
      // 적용 옵션은 받은 쿠폰에서만 알 수 있다.
      const partial = memberCoupon && skuIds.some(id => !memberCoupon.skuIds.includes(id))
      const details = [
        usable && `적용가 ${formatPrice(Math.max(0, price - discount))}`,
        memberCoupon ? `${formatFullDateTime(memberCoupon.expiresAt)}까지 사용` : !issuance && `${formatFullDateTime(coupon.endsAt)}까지 받기`,
        partial && '일부 옵션 제외',
      ].filter(Boolean)
      return <article className={styles.coupon} key={coupon.couponId} aria-label={coupon.name}>
        <div className={styles.text}>
          <p className={styles.name}><strong>{formatPrice(discount)} 할인</strong> {coupon.name}</p>
          {details.length > 0 && <p className={styles.muted}>{details.join(' · ')}</p>}
        </div>
        {memberCoupon ? <Button variant="secondary" size="S" disabled>{status === 'AVAILABLE' ? '받기 완료' : couponStatusLabel[status!]}</Button>
          : requested.includes(coupon.couponId) ? <Button variant="secondary" size="S" disabled>신청함</Button>
          : issuance ? <Button variant="secondary" size="S" disabled>{issuance}</Button>
          : memberId ? <Button variant="secondary" size="S" aria-label={busy === coupon.couponId ? undefined : '쿠폰 받기'} disabled={!!busy || checking || !!mine.error} onClick={() => claim(coupon.couponId)}>{busy === coupon.couponId ? '받는 중…' : '받기'}</Button>
          : <ButtonLink to="/login" size="S" variant="secondary" aria-label="로그인하고 쿠폰 받기" state={{ from: `/products/${productId}` }}>받기</ButtonLink>}
      </article>
    })}
  </>
}
