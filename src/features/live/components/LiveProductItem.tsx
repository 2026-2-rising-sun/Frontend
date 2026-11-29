import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../../../app/apiContext'
import { Button, ButtonLink, Thumbnail } from '../../../components/ui'
import type { Product } from '../../../domain/types'
import { formatPrice } from '../../../lib/format'
import { onceVisible, reportInteraction } from '../interactions'
import styles from './LiveProductItem.module.css'

/**
 * Figma "Live Product Item"의 판매 상태(Selling · SoldOut).
 * 방송 상품은 P1 에서 "바로 구매"만 제공한다 (장바구니는 P2). 주문 화면은 일반 구매와 동일하다.
 */
export function LiveProductItem({ product, liveId }: { product: Product; liveId: string }) {
  const api = useApi()
  const ref = useRef<HTMLDivElement>(null)
  const productId = Number(product.id)
  // 상품은 15초마다 다시 조회되지만 같은 마운트에서는 노출을 한 번만 보낸다. (정리 함수가 전송 후에는 아무것도 하지 않는다)
  useEffect(() => onceVisible(ref.current, () => reportInteraction(api, liveId, { type: 'PRODUCT_IMPRESSION', productId })), [api, liveId, productId])
  const soldOut = product.missing || product.status !== 'SELLING' || product.purchasable === false
  return (
    <div ref={ref} className={[styles.item, soldOut && styles.soldOut].filter(Boolean).join(' ')}>
      <Link to={`/products/${product.id}`} className={styles.link} onClick={() => reportInteraction(api, liveId, { type: 'PRODUCT_DETAIL_CLICK', productId })}>
        <Thumbnail src={product.imageUrl} alt={product.name} className={styles.thumb} />
        <span className={styles.text}>
          <span className={styles.name}>{product.name}</span>
          <span className={styles.price}>{formatPrice(product.price)}</span>
        </span>
      </Link>
      {soldOut ? (
        <Button size="S" disabled>
          품절
        </Button>
      ) : (
        <ButtonLink size="S" to={`/checkout?productId=${product.id}&quantity=1`} onClick={() => reportInteraction(api, liveId, { type: 'PRODUCT_BUY_CLICK', productId })}>
          바로 구매
        </ButtonLink>
      )}
    </div>
  )
}
