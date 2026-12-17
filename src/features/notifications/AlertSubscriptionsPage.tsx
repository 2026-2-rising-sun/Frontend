import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { liveEnabled } from '../../app/liveEnabled'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button } from '../../components/ui'
import type { AlertKind, AlertSubscription } from '../../domain/notifications'
import { useSession } from '../auth/useSession'
import { SubscriptionItem } from './SubscriptionItem'
import styles from './notifications.module.css'

export function AlertSubscriptionsPage() {
  const session = useSession()
  return <PageContainer><div><Link to="/notifications" className={styles.back}><span aria-hidden="true">← </span>알림함</Link><h1 className="t-h1">내 알림 신청</h1></div>
    {session && <><SubscriptionList key={`${session.memberId}:broadcast`} kind="broadcast" /><SubscriptionList key={`${session.memberId}:restock`} kind="restock" /></>}
  </PageContainer>
}
function SubscriptionList({ kind }: { kind: AlertKind }) {
  const api = useApi()
  const [items, setItems] = useState<AlertSubscription[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [hasNext, setHasNext] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const lock = useRef(false)
  const label = kind === 'broadcast' ? '방송 시작' : '재입고'
  const load = async (next: string | null, run = generation.current) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try {
      const page = await api.notifications.subscriptions(kind, next)
      if (run !== generation.current) return
      setItems(old => next ? [...old, ...page.items.filter(item => !old.some(previous => previous.targetId === item.targetId))] : page.items)
      setCursor(page.nextCursor); setHasNext(page.hasNext && !!page.nextCursor)
    } catch (e) { if (run === generation.current) setError(e instanceof Error ? e.message : '신청 목록을 불러오지 못했어요.') }
    finally { if (run === generation.current) { lock.current = false; setBusy(false) } }
  }
  useEffect(() => {
    const run = ++generation.current; lock.current = false
    void load(null, run)
    return () => { generation.current = run + 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, kind])
  const remove = async (id: string) => {
    if (lock.current) return
    const run = generation.current
    lock.current = true; setBusy(true); setError('')
    try {
      await (kind === 'broadcast' ? api.notifications.unregisterBroadcast(id) : api.notifications.unregisterRestock(id))
      if (run === generation.current) setItems(old => old.filter(item => item.targetId !== id))
    } catch (e) { if (run === generation.current) setError(e instanceof Error ? e.message : '알림 해제에 실패했어요.') }
    finally { if (run === generation.current) { lock.current = false; setBusy(false) } }
  }
  // 방송을 끈 동안에는 남아 있는 신청이 있을 때만 보여 해제할 수 있게 한다.
  if (kind === 'broadcast' && !liveEnabled && !items.length && !error) return null
  return <section className={styles.section} aria-label={`${label} 신청 목록`}>
    <div className={styles.head}><h2 className="t-h4">{label} 알림</h2><Button size="S" variant="secondary" disabled={busy} onClick={() => void load(null)}>새로고침</Button></div>
    {kind === 'restock' && items.length > 0 && <p className={styles.meta}>재입고되면 한 번 알려 드려요.</p>}
    {error && <Alert type="danger" title={error}><Button size="S" variant="secondary" disabled={busy} onClick={() => void load(null)}>다시 시도</Button></Alert>}
    {!busy && !error && !items.length && <p className={styles.meta}>신청한 {label} 알림이 없어요.</p>}
    {items.length > 0 && <ul className={styles.list}>{items.map(item => <SubscriptionItem key={`${kind}:${item.targetId}`} kind={kind} item={item} busy={busy} onRemove={() => void remove(item.targetId)} />)}</ul>}
    {hasNext && <div className={styles.more}><Button variant="secondary" disabled={busy} onClick={() => void load(cursor)}>신청 더 보기</Button></div>}
  </section>
}
