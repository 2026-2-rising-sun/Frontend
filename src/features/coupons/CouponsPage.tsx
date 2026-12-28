import { useRef, useState } from 'react'
import { useSession } from '../auth/useSession'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { AsyncView } from '../../components/AsyncView'
import { Alert, Button, Chip, ResultState, Skeleton } from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import { formatPrice, formatFullDateTime } from '../../lib/format'
import { claimMessage, couponStatusLabel } from '../../domain/coupons'
import { isApiError } from '../../domain/errors'
import styles from './coupons.module.css'
export function CouponsPage() {
  const session = useSession(); const [tab, setTab] = useState<'mine' | 'available'>('mine'); const [page, setPage] = useState(0)
  const [message, setMessage] = useState(''); const [error, setError] = useState('')
  function move(next: number) { setPage(next); setMessage(''); setError('') }
  return <PageContainer><h1 className="t-h1">쿠폰함</h1><div className={styles.actions}>{(['mine', 'available'] as const).map(t => <Chip key={t} selected={tab === t} onClick={() => { setTab(t); move(0) }}>{t === 'mine' ? '내 쿠폰' : '받을 수 있는 쿠폰'}</Chip>)}</div>
    {message && <p role="status">{message}</p>}{error && <Alert type="danger" title={error} />}
    <CouponResults key={`${session?.memberId}:${tab}:${page}`} tab={tab} page={page} onPageChange={move} onClaim={(done, failure) => { setMessage(done); setError(failure) }} onFirstPage={() => setPage(0)} />
  </PageContainer>
}
function CouponResults({ tab, page, onPageChange, onClaim, onFirstPage }: { tab: 'mine' | 'available'; page: number; onPageChange: (page: number) => void; onClaim: (message: string, error: string) => void; onFirstPage: () => void }) {
  const api = useApi()
  const [busy, setBusy] = useState(''); const lock = useRef(false)
  const data = useAsync(async () => tab === 'mine' ? (await api.coupons.mine(page)).map(c => ({ ...c, label: couponStatusLabel[c.status] })) : (await api.coupons.available(page)).map(c => ({ ...c, label: `${c.remaining.toLocaleString()}장 남음` })), [api, tab, page])
  // 발급된 쿠폰은 목록에서 빠져 순서가 당겨지므로 첫 페이지부터 다시 조회한다. 접수만 된 쿠폰은 발급될 때까지 목록에 남는다.
  function reloadFromStart() { if (page) onFirstPage(); else data.reload() }
  async function claim(id: string) {
    if (lock.current) return
    lock.current = true; setBusy(id); onClaim('', '')
    try {
      onClaim(claimMessage(await api.coupons.claim(id)), '')
      reloadFromStart()
    } catch (e) {
      onClaim('', e instanceof Error ? e.message : '쿠폰을 받지 못했어요.')
      if (isApiError(e) && e.code === 'COUPON_NOT_CLAIMABLE') reloadFromStart()
    } finally { lock.current = false; setBusy('') }
  }
  return <>
    {data.error && data.data && <Alert type="warning" title="최신 쿠폰을 확인하지 못했어요"><Button size="S" variant="secondary" onClick={data.reload}>다시 시도</Button></Alert>}
    <AsyncView state={data} skeleton={<Skeleton height={160} />}>{items => items.length ? <div className={styles.grid}>{items.map(c => {
      const closed = 'status' in c && (c.status === 'USED' || c.status === 'EXPIRED')
      return <article className={[styles.coupon, closed && styles.closed].filter(Boolean).join(' ')} key={c.id}>
        <strong className={styles.amount}>{formatPrice(c.fixedDiscount)} 할인</strong>
        <h2 className={styles.name}>{c.name}</h2>
        <p className={styles.muted}>{formatFullDateTime(c.expiresAt)}까지 사용</p>
        {'endsAt' in c && <p className={styles.muted}>{formatFullDateTime(c.endsAt)}까지 받기</p>}
        <div className={styles.foot}><span className={styles.muted}>{c.label}</span>{'endsAt' in c && <Button size="S" aria-label={busy === c.id ? undefined : '쿠폰 받기'} disabled={!!busy || data.loading} onClick={() => claim(c.id)}>{busy === c.id ? '받는 중…' : '받기'}</Button>}</div>
      </article>
    })}</div> : <ResultState type="empty" title={tab === 'mine' ? '보유한 쿠폰이 없어요' : '지금 받을 수 있는 쿠폰이 없어요'} />}</AsyncView>
    {(page > 0 || (data.data?.length ?? 0) >= 20) && <div className={styles.pages}><Button variant="secondary" disabled={!page || data.loading} onClick={() => onPageChange(page - 1)}>이전</Button><span>{page + 1}</span><Button variant="secondary" disabled={data.loading || !data.data || data.data.length < 20} onClick={() => onPageChange(page + 1)}>다음</Button></div>}
  </>
}
