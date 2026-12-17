import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { Alert, Button, ButtonLink, Skeleton } from '../../components/ui'
import { orderPath } from '../../domain/orders'
import { useSession } from '../auth/useSession'
import { cartOrder, directOrder, startOrder } from './startOrder'

/** 주문을 만들고 주문번호 주소로 옮긴다. 주문서는 OrderSheetPage 가 그린다. */
export function CheckoutPage() {
  const api = useApi(); const member = useSession()?.memberId; const navigate = useNavigate()
  const { pathname, search } = useLocation(); const [params] = useSearchParams()
  const fromCart = pathname === '/checkout/cart'
  // 방송 화면은 SKU 없이 상품만 넘긴다. 옵션을 고를 수 있게 상품 상세로 보낸다.
  const productOnly = !fromCart && !params.get('skuId') ? params.get('productId') : null
  const [error, setError] = useState(''); const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!member || productOnly) return
    let disposed = false
    const query = new URLSearchParams(search)
    startOrder(api, member, pathname + search, () => fromCart ? cartOrder(api, query) : directOrder(query))
      .then(number => { if (!disposed) navigate(orderPath(number), { replace: true }) })
      .catch((cause: unknown) => { if (!disposed) setError(cause instanceof Error ? cause.message : '주문서를 만들지 못했어요.') })
    return () => { disposed = true }
  }, [api, member, productOnly, fromCart, pathname, search, navigate, attempt])
  if (productOnly) return <Navigate replace to={`/products/${encodeURIComponent(productOnly)}`} />
  return <PageContainer><h1 className="t-h1">주문서</h1>
    {error ? <>
      <Alert type="danger" title="주문서를 만들지 못했어요">{error}</Alert>
      <Button onClick={() => { setError(''); setAttempt(n => n + 1) }}>다시 시도</Button>
      {fromCart
        ? <ButtonLink variant="secondary" to="/cart">장바구니로 돌아가기</ButtonLink>
        : <ButtonLink variant="secondary" to="/">쇼핑 계속하기</ButtonLink>}
    </> : <Skeleton height={320} />}
  </PageContainer>
}
