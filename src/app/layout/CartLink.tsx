import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ShoppingIcon } from '../../components/icons'
import { useSession } from '../../features/auth/useSession'
import { useApi } from '../apiContext'
import styles from './Header.module.css'

/** 장바구니 링크. 담은 상품 수를 함께 보인다. 담기·삭제·결제 뒤에는 'cart-changed' 로 다시 센다. */
export function CartLink() {
  const api = useApi(); const session = useSession()
  const [count, setCount] = useState<{ session: typeof session; value: number }>()
  useEffect(() => {
    if (!session) return
    let generation = 0
    const update = () => {
      const run = ++generation
      // 개수를 읽지 못하면 숫자만 감춘다.
      void api.cart.list().then(items => { if (run === generation) setCount({ session, value: items.length }) })
        .catch(() => { if (run === generation) setCount(undefined) })
    }
    update()
    window.addEventListener('cart-changed', update)
    return () => { generation++; window.removeEventListener('cart-changed', update) }
  }, [api, session])
  const value = session && count?.session === session ? count.value : 0
  return <Link to="/cart" className={styles.iconLink} aria-label={value ? `장바구니, 상품 ${value}개` : '장바구니'}>
    <span className={styles.iconBox}><ShoppingIcon size={24} strokeWidth="1.6" />{value > 0 && <span className={styles.iconCount}>{value > 99 ? '99+' : value}</span>}</span>
    <span className={styles.iconText}>장바구니</span>
  </Link>
}
