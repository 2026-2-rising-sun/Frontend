import { useState } from 'react'
import { Link, NavLink, Navigate, useNavigate } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, Input } from '../../components/ui'
import { orderPath, orderItemName, type Order } from '../../domain/orders'
import { useAsync } from '../../hooks/useAsync'
import { formatOrderDate, formatPrice } from '../../lib/format'
import { allMyCoupons } from '../coupons/applicableCoupons'
import { useSession } from './useSession'
import styles from './AccountPage.module.css'

const SHOPPING = [
  { to: '/orders/lookup', title: '주문 내역' },
  { to: '/orders/claims', title: '취소·환불 내역' },
  { to: '/cart', title: '장바구니' },
  { to: '/notifications/subscriptions', title: '알림 신청 목록' },
  { to: '/notifications', title: '알림함' },
]
// shortcut: 주문 현황 숫자는 고정값이다. 상태별 건수 API 가 생기면 그 값으로 바꾼다.
const ORDER_STATUS_COUNTS = [['결제 대기', 1], ['결제 완료', 2], ['배송 준비중', 0], ['배송중', 0], ['배송 완료', 0]] as const
const RECENT_ORDERS = 5
const ORDER_STATUS_LABEL: Record<Order['status'], string> = {
  DRAFT: '주문 작성 중', PENDING: '결제 대기', PROCESSING: '결제 확인 중', PAID: '결제 완료', EXPIRED: '기한 만료', CANCELLED: '주문 취소',
}
const orderLabel = (order: Order) =>
  order.items.length && order.items.every(item => item.status === 'REFUNDED') ? '전체 환불'
    : order.items.some(item => item.status === 'REFUNDED' || item.status === 'PARTIALLY_REFUNDED') ? '부분 환불'
      : ORDER_STATUS_LABEL[order.status]
const orderTitle = (order: Order) => order.items.length ? `${orderItemName(order.items[0])}${order.items.length > 1 ? ` 외 ${order.items.length - 1}건` : ''}` : '상품 없음'

/** 요약·최근 주문. 하나가 실패해도 나머지는 보인다. */
function Overview() {
  const api = useApi()
  const state = useAsync(() => Promise.allSettled([
    allMyCoupons(api.coupons.mine).then(list => list.filter(c => c.status === 'AVAILABLE' && Date.parse(c.expiresAt) > Date.now()).length), api.notifications.unreadCount(), api.orders.list({ size: RECENT_ORDERS }),
  ]), [api])
  if (!state.data) return <p role="status" className={styles.loading}>불러오는 중…</p>
  const [coupons, unread, orders] = state.data
  const couponCount = coupons.status === 'fulfilled' ? coupons.value : '-'
  return <>
    <dl className={styles.summary} aria-label="요약">
      <div><dt>사용 가능한 쿠폰</dt><dd>{couponCount}{typeof couponCount === 'number' && '장'}</dd></div>
      <div><dt>안 읽은 알림</dt><dd>{unread.status === 'fulfilled' ? `${unread.value}건` : '-'}</dd></div>
    </dl>
    <section className={styles.section} aria-labelledby="status-title">
      <h2 id="status-title" className="t-h4">주문 현황</h2>
      <ul className={styles.counts}>{ORDER_STATUS_COUNTS.map(([label, count]) => <li key={label}><span>{label}</span><strong>{count}</strong></li>)}</ul>
    </section>
    <section className={styles.section} aria-labelledby="recent-title">
      <div className={styles.sectionHead}><h2 id="recent-title" className="t-h4">최근 주문</h2><Link to="/orders/lookup">더보기</Link></div>
      {orders.status === 'rejected' ? <Alert type="danger" title="최근 주문을 불러오지 못했어요." />
        : orders.value.items.length === 0 ? <p className={styles.loading}>최근 주문이 없어요.</p>
          : <ul className={styles.orders}>{orders.value.items.slice(0, RECENT_ORDERS).map(order => <li key={order.orderNumber}>
            <Link to={orderPath(order.orderNumber)}>
              <span className={styles.meta}>{formatOrderDate(order.createdAt)} · 주문번호 {order.orderNumber}</span>
              <strong>{orderTitle(order)}</strong>
              <span>{formatPrice(order.paymentAmount)}</span>
            </Link>
            <span className={styles.badge}>{orderLabel(order)}</span>
          </li>)}</ul>}
    </section>
  </>
}

export function AccountPage() {
  const session = useSession()
  const { auth } = useApi()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ type: 'success' | 'danger'; message: string } | null>(null)
  if (!session) return <Navigate to="/login" replace state={{ from: '/account' }} />
  async function action(fn: () => Promise<void>, message: string) {
    if (busy) return
    setBusy(true); setNotice(null)
    try {
      await fn()
      if (message) setNotice({ type: 'success', message })
    } catch (e) {
      setNotice({ type: 'danger', message: e instanceof Error ? e.message : '처리하지 못했어요.' })
    } finally { setBusy(false) }
  }
  const shopping = [...SHOPPING, ...(session.role === 'SELLER' ? [{ to: '/seller/products', title: '판매자 센터' }] : [])]
  const link = (item: { to: string; title: string }) => <NavLink key={item.to} to={item.to} className={styles.link}>{item.title}</NavLink>
  return <PageContainer>
    <h1 className="t-h1">마이페이지</h1>
    <div className={styles.layout}>
    <aside className={styles.sidebar}>
      <nav className={styles.nav} aria-label="마이페이지 메뉴">
        <h2 className={styles.group}>쇼핑 활동</h2>
        {shopping.map(link)}
        <h2 className={styles.group}>혜택</h2>
        {link({ to: '/coupons', title: '쿠폰함' })}
        <h2 className={styles.group}>계정 설정</h2>
        <button type="button" className={styles.link} disabled={busy} onClick={() => { setName(session.displayName); setEditingName(true); setNotice(null) }}>이름 변경</button>
        <button type="button" className={styles.link} disabled={busy} onClick={() => action(async () => { await auth.logout(); navigate('/login') }, '')}>로그아웃</button>
        {session.role === 'SELLER' && <button type="button" className={styles.link} disabled={busy} onClick={() => action(async () => { await auth.revokeSessions(); navigate('/login') }, '')}>모든 기기에서 로그아웃</button>}
        <button type="button" className={[styles.link, styles.withdrawToggle].join(' ')} aria-expanded={confirm} aria-controls="withdraw-form" disabled={busy} onClick={() => { setConfirm(v => !v); setPassword(''); setNotice(null) }}>회원 탈퇴</button>
      </nav>
    </aside>
    <div className={styles.main}>
    <section className={styles.profile} aria-label="내 프로필">
      <h2 className="t-h3"><span>{session.displayName}</span>님</h2><p>{session.email}</p>
    </section>
    {notice && <Alert type={notice.type} title={notice.message} />}
    {editingName && <section className={styles.card} aria-labelledby="name-title">
      <h2 id="name-title" className="t-h4">이름 변경</h2>
      <form className={styles.form} onSubmit={e => { e.preventDefault(); if (name.trim() && name.trim() !== session.displayName) void action(async () => { await auth.updateName(name.trim()); setEditingName(false) }, '이름을 변경했어요.') }}>
        <Input label="변경할 이름" value={name} onChange={e => setName(e.target.value)} maxLength={80} required disabled={busy} />
        <div className={styles.actions}><Button type="submit" disabled={busy || !name.trim() || name.trim() === session.displayName}>{busy ? '저장 중…' : '이름 저장'}</Button><Button variant="secondary" disabled={busy} onClick={() => setEditingName(false)}>취소</Button></div>
      </form>
    </section>}
    {confirm && <section aria-label="회원 탈퇴" className={styles.card}><form id="withdraw-form" className={styles.form} onSubmit={e => { e.preventDefault(); void action(async () => { await auth.withdraw(password); navigate('/') }, '') }}>
          <Alert type="warning" title="탈퇴 후에는 주문·계정에 다시 접근할 수 없어요" />
          <Input label="현재 비밀번호" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required disabled={busy} />
          <div className={styles.actions}><Button type="submit" variant="danger" disabled={busy || !password}>{busy ? '처리 중…' : '탈퇴 확정'}</Button><Button variant="secondary" disabled={busy} onClick={() => { setConfirm(false); setPassword('') }}>취소</Button></div>
</form></section>}
    <Overview />
    </div>
    </div>
  </PageContainer>
}
