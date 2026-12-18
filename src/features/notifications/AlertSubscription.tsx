import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { Alert, Button, ButtonLink } from '../../components/ui'
import { useSession } from '../auth/useSession'
import styles from './notifications.module.css'
/** targetId 는 방송 ID 또는 SKU ID 다. 재입고 신청은 SKU 의 상품 ID 도 함께 보낸다. */
type Props = { kind: 'broadcast'; targetId: string; productId?: undefined } | { kind: 'restock'; targetId: string; productId: string }
export function AlertSubscription(props: Props) {
  const { kind, targetId } = props
  const session = useSession(); const location = useLocation()
  const label = kind === 'broadcast' ? '방송 시작' : '재입고'
  if (!session) return <ButtonLink variant="secondary" fullWidth to="/login" state={{ from: location.pathname }}>로그인하고 {label} 알림 신청</ButtonLink>
  return <SubscriptionForm key={`${session.memberId}:${kind}:${targetId}`} {...props} />
}
function SubscriptionForm({ kind, targetId, productId }: Props) {
  const api = useApi()
  const label = kind === 'broadcast' ? '방송 시작' : '재입고'
  const [subscribed, setSubscribed] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false); const [error, setError] = useState('')
  const generation = useRef(0); const lock = useRef(false)
  const load = async (run: number) => {
    setLoading(true); setError('')
    try {
      const state = await api.notifications.subscriptionState(kind, targetId)
      if (run === generation.current) setSubscribed(state)
    } catch (e) { if (run === generation.current) setError(e instanceof Error ? e.message : '신청 상태를 불러오지 못했어요.') }
    finally { if (run === generation.current) setLoading(false) }
  }
  useEffect(() => {
    const run = ++generation.current
    void load(run)
    return () => { generation.current = run + 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, kind, targetId])
  const change = async (subscribe: boolean) => {
    if (lock.current) return
    const run = generation.current; lock.current = true; setPending(true); setError('')
    try {
      if (kind === 'broadcast') await (subscribe ? api.notifications.registerBroadcast(targetId) : api.notifications.unregisterBroadcast(targetId))
      else await (subscribe ? api.notifications.registerRestock(targetId, productId) : api.notifications.unregisterRestock(targetId))
      if (run === generation.current) setSubscribed(subscribe)
    } catch (e) { if (run === generation.current) setError(e instanceof Error ? e.message : '알림 설정에 실패했어요.') }
    finally { if (run === generation.current) { lock.current = false; setPending(false) } }
  }
  return <section className={styles.subscribe} aria-label={`${label} 알림`}>
    {subscribed
      ? <div className={styles.subscribed}><p role="status">{label} 알림 신청 완료</p><Button size="S" variant="secondary" disabled={pending || loading} onClick={() => void change(false)}>해제</Button></div>
      : <Button variant="secondary" fullWidth disabled={pending || loading || subscribed === null} onClick={() => void change(true)}>{label} 알림 신청</Button>}
    {error && <Alert type="danger" title={error}>{subscribed === null && <Button size="S" variant="secondary" disabled={loading} onClick={() => void load(generation.current)}>다시 시도</Button>}</Alert>}
  </section>
}
