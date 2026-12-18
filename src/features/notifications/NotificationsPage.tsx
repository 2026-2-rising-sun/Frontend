import { liveEnabled } from '../../app/liveEnabled'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, ResultState } from '../../components/ui'
import { notificationTarget, type Notification } from '../../domain/notifications'
import { formatFullDateTime } from '../../lib/format'
import { useSession } from '../auth/useSession'
import styles from './notifications.module.css'

export function NotificationsPage() {
  const api = useApi()
  const session = useSession()
  const [items, setItems] = useState<Notification[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [hasNext, setHasNext] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [notice, setNotice] = useState('')
  const readBusy = useRef(false)
  const generation = useRef(0)
  const busy = useRef(false)
  const load = async (next: string | null, run = generation.current, afterRead = false) => {
    if (busy.current || (readBusy.current && !afterRead)) return
    busy.current = true; setLoading(true); setError('')
    try {
      const page = await api.notifications.list(next)
      if (run !== generation.current) return
      setItems(previous => next ? [...previous, ...page.items.filter(item => !previous.some(old => old.id === item.id))] : page.items)
      setCursor(page.nextCursor); setHasNext(page.hasNext && !!page.nextCursor)
    } catch (e) { if (run === generation.current) setError(e instanceof Error ? e.message : '알림을 불러오지 못했어요.') }
    finally { if (run === generation.current) { busy.current = false; setLoading(false) } }
  }
  useEffect(() => {
    const run = ++generation.current
    busy.current = false; readBusy.current = false
    setItems([]); setCursor(null); setHasNext(false); setLoading(false); setReading(false); setNotice(''); setError('')
    if (session) void load(null, run)
    return () => { generation.current = run + 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, session])
  const markAllRead = async () => {
    if (readBusy.current || busy.current || !session) return
    const run = generation.current
    readBusy.current = true; setReading(true); setError(''); setNotice('')
    try {
      await api.notifications.readAll()
      if (run !== generation.current) return
      setNotice('알림을 모두 읽음 처리했어요.')
      // 목록 재조회가 실패해도 성공한 읽음 처리는 배지에 반영한다.
      window.dispatchEvent(new Event('notifications-changed'))
      await load(null, run, true)
    } catch (e) { if (run === generation.current) setError(e instanceof Error ? e.message : '전체 읽음 처리에 실패했어요.') }
    finally { if (run === generation.current) { readBusy.current = false; setReading(false) } }
  }
  const markRead = (id: string) => {
    const run = generation.current
    api.notifications.read(id).then(() => {
      // 링크를 눌러 화면이 바뀌어도 배지는 갱신해야 해서 이벤트를 먼저 보낸다.
      window.dispatchEvent(new Event('notifications-changed'))
      if (run !== generation.current) return
      setItems(previous => previous.map(item => item.id === id ? { ...item, readAt: new Date().toISOString() } : item))
    }).catch(() => { /* 읽음 처리 실패는 이동을 막지 않는다. 다음 조회에서 다시 안 읽음으로 보인다. */ })
  }
  if (!session) return <PageContainer><h1 className="t-h1">알림함</h1><Link to="/login" state={{ from: '/notifications' }}>로그인하고 알림 확인하기</Link></PageContainer>
  return <PageContainer>
    <div className={styles.head}>
      <h1 className="t-h1">알림함</h1>
      <div className={styles.row}>
        <Link to="/notifications/subscriptions" className={styles.link}>알림 신청 관리</Link>
        <Button variant="secondary" size="S" disabled={loading || reading} onClick={() => void load(null)}>새로고침</Button>
        <Button variant="secondary" size="S" disabled={loading || reading} onClick={() => void markAllRead()}>{reading ? '처리 중…' : '전체 읽음'}</Button>
      </div>
    </div>
    {notice && <p className={styles.meta} role="status">{notice}</p>}
    {error && <Alert type="danger" title={error}><Button variant="secondary" size="S" disabled={loading || reading} onClick={() => void load(null)}>다시 시도</Button></Alert>}
    {loading && <p className={styles.meta} role="status">알림을 불러오는 중이에요.</p>}
    {!loading && !error && !items.length && <ResultState type="empty" title="아직 받은 알림이 없어요" action={<ButtonLink to={liveEnabled ? '/lives' : '/'}>{liveEnabled ? '방송 둘러보기' : '쇼핑하러 가기'}</ButtonLink>} />}
    {items.length > 0 && <ul className={styles.list}>{items.map(item => {
      const target = item.linkType === 'BROADCAST' && !liveEnabled ? null : notificationTarget(item)
      const content = <>
        <span className={styles.title}>{!item.readAt && <span className={styles.dot}><span className="sr-only">새 알림</span></span>}<span>{item.title}</span></span>
        <span className={styles.body}>{item.body}</span>
        <time className={styles.meta} dateTime={item.occurredAt}>{formatFullDateTime(item.occurredAt)}</time>
      </>
      return <li key={item.id}>{target ? <Link to={target} className={styles.item} onClick={() => { if (!item.readAt) markRead(item.id) }}>{content}</Link> : <button type="button" className={styles.item} onClick={() => { if (!item.readAt) markRead(item.id) }}>{content}</button>}</li>
    })}</ul>}
    {hasNext && <div className={styles.more}><Button variant="secondary" disabled={loading || reading} onClick={() => void load(cursor)}>알림 더 보기</Button></div>}
  </PageContainer>
}
