import { exhibitionsEnabled } from '../exhibitionsEnabled'
import { liveEnabled } from '../liveEnabled'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { NotificationBadge } from '../../features/notifications/NotificationBadge'
import { useSession } from '../../features/auth/useSession'
import { UserIcon } from '../../components/icons'
import { SearchBox } from '../../components/SearchBox'
import { subcategoriesOf } from '../../domain/subcategories'
import { PRODUCT_CATEGORIES, type ProductCategory } from '../../domain/types'
import { useApi } from '../apiContext'
import { CartLink } from './CartLink'
import styles from './Header.module.css'

const categoryPath = (value: ProductCategory) => `/categories/${value.toLowerCase()}`
const NAV = [
  ...(liveEnabled ? [{ to: '/today', label: '오특' }, { to: '/lives', label: '라이브' }] : []),
  ...(exhibitionsEnabled ? [{ to: '/exhibitions', label: '기획전' }] : []),
  ...PRODUCT_CATEGORIES.map(category => ({ to: categoryPath(category.value), label: category.label })),
]
/** 맨 위는 로그인 줄, 가운데는 로고·검색·바로가기(알림, 마이페이지, 장바구니), 아래는 카테고리 버튼과 분류 탭이다. */
export function Header() {
  const session = useSession()
  const { auth } = useApi()
  const navigate = useNavigate()
  async function logout() {
    try { await auth.logout() } finally { navigate('/login') }
  }
  return (
    <header className={styles.header}>
      <div className={styles.utility}>
        <nav className={styles.utilityInner} aria-label="계정 메뉴">
          {session ? (
            <button type="button" className={styles.utilityLink} onClick={() => { void logout().catch(() => {}) }}>로그아웃</button>
          ) : <>
            <Link to="/login" className={styles.utilityLink}>로그인</Link>
            <Link to="/signup" className={styles.utilityLink}>회원가입</Link>
          </>}
        </nav>
      </div>
      <div className={styles.inner}>
        <Link to="/" className={styles.logo} aria-label="BERRY ON 홈">BERRY ON</Link>
        <SearchBox className={styles.search} />
        <nav className={styles.icons} aria-label="바로가기">
          <NotificationBadge />
          <Link to="/account" className={styles.iconLink}>
            <span className={styles.iconBox}><UserIcon size={24} strokeWidth="1.6" /></span><span className={styles.iconText}>마이페이지</span>
          </Link>
          <CartLink />
        </nav>
      </div>
      <div className={styles.navigation}>
        <div className={styles.navInner}>
        <CategoryMenu />
        {/* 좁은 화면에서는 탭을 가로로 밀어 본다. */}
        <nav className={styles.nav} aria-label="주요 메뉴">
          {NAV.map(item => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => [styles.link, isActive && styles.active].filter(Boolean).join(' ')}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        </div>
      </div>
    </header>
  )
}

/** "카테고리"를 누르면 머리글 아래에 분류와 세부 분류를 펼친다. 바깥 클릭, Esc, 항목 선택 시 닫는다. */
function CategoryMenu() {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) { if (event.key === 'Escape') { setOpen(false); button.current?.focus() } return }
      const target = event.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])
  return <>
    <button ref={button} type="button" className={styles.categoryButton} aria-expanded={open} aria-controls="category-menu" onClick={() => setOpen(value => !value)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
      카테고리
    </button>
    {open && <div ref={panel} id="category-menu" className={styles.categoryPanel}>
      <ul className={styles.categoryGrid}>
        {PRODUCT_CATEGORIES.map(category => <li key={category.value} className={styles.categoryColumn}>
          <Link to={categoryPath(category.value)} className={styles.categoryName} onClick={() => setOpen(false)}>{category.label}<span aria-hidden="true">›</span></Link>
          <ul className={styles.subList} aria-label={`${category.label} 세부 카테고리`}>
            {subcategoriesOf(category.value).map(sub => <li key={sub.value}>
              <Link to={`${categoryPath(category.value)}?sub=${sub.value}`} className={styles.subLink} onClick={() => setOpen(false)}>{sub.label}</Link>
            </li>)}
          </ul>
        </li>)}
      </ul>
    </div>}
  </>
}
