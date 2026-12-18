import { Link } from 'react-router-dom'
import { trackBannerClick } from '../../analytics'
import { useApi } from '../../app/apiContext'
import { ButtonLink, Thumbnail } from '../../components/ui'
import type { Banner } from '../../domain/banners'
import type { Product } from '../../domain/types'
import { useAsync } from '../../hooks/useAsync'
import { formatPrice } from '../../lib/format'
import { displayPrice } from '../shopping/liveDeal'
import { discountRate } from '../shopping/productCardInfo'
import { loadBannerProduct } from './bannerProduct'
import styles from './PromoSlide.module.css'

const TONES = ['berry', 'raspberry', 'plum']

/** 메인 배너 자리(HOME_HERO)의 기획전 배너 한 장. position 은 자리 안에서 1부터 센 순서다. */
export function PromoSlide({ banner, position }: { banner: Banner; position: number }) {
  const api = useApi()
  // 상품을 못 가져오면(오류, 없음) 도형 그래픽으로 대신한다.
  const product = useAsync(() => loadBannerProduct(api, banner), [api, banner.linkUrl]).data ?? null
  const tone = TONES.includes(banner.tone) ? banner.tone : 'berry'
  return <section className={[styles.promo, styles[tone]].join(' ')} aria-label={`기획전: ${banner.headline.join(' ')}`}
    data-banner-id={banner.bannerId} data-banner-slot={banner.slot} data-banner-position={position}>
    <div className={styles.text}>
      {banner.eyebrow && <p className={styles.eyebrow}>{banner.eyebrow}</p>}
      <span className={styles.rule} aria-hidden="true" />
      <h2 className={styles.title}>{banner.headline.map((line, i) => <span key={`${i}-${line}`}>{line}</span>)}</h2>
      {banner.description && <p className={styles.description}>{banner.description}</p>}
      {banner.ctaLabel && <ButtonLink to={banner.linkUrl} variant="secondary" className={styles.cta} onClick={() => trackBannerClick(banner.bannerId, banner.slot, position)}>{banner.ctaLabel} →</ButtonLink>}
    </div>
    {product ? <FeaturedProduct product={product} /> : <div className={styles.art} aria-hidden="true"><span /><span /><span /></div>}
  </section>
}

function FeaturedProduct({ product }: { product: Product }) {
  const shown = displayPrice(product)
  const rate = discountRate(shown.before, shown.price)
  return <Link to={`/products/${product.id}`} className={styles.product} aria-label={`${product.name} ${formatPrice(shown.price)}`}>
    <Thumbnail src={product.imageUrl} alt="" ratio="1 / 1" className={styles.photo} />
    <span className={styles.productInfo}>
      <span className={styles.productName}>{product.name}</span>
      <span className={styles.productPrice}>{rate && <span className={styles.rate}>{rate}%</span>}{formatPrice(shown.price)}</span>
    </span>
  </Link>
}
