import { useState } from 'react'
import { trackBannerClick } from '../../analytics'
import { ButtonLink } from '../../components/ui'
import type { Banner } from '../../domain/banners'
import { BANNER_PHOTOS } from './bannerPhotos'
import styles from './PromoSlide.module.css'

const TONES = ['berry', 'raspberry', 'plum']

/**
 * 메인 배너 자리(HOME_HERO)의 기획전 배너 한 장. position 은 자리 안에서 1부터 센 순서다.
 * 사진이 배너 전체를 덮고 문구는 그 위 왼쪽에 겹친다. 사진이 없거나 불러오지 못하면 바탕색 위에 문구만 보인다.
 */
export function PromoSlide({ banner, position }: { banner: Banner; position: number }) {
  const tone = TONES.includes(banner.tone) ? banner.tone : 'berry'
  const src = banner.imageUrl ?? BANNER_PHOTOS[banner.bannerId]
  const [failed, setFailed] = useState<string>()
  const photo = !!src && failed !== src
  return <section className={[styles.promo, styles[tone], photo && styles.withPhoto].filter(Boolean).join(' ')} aria-label={`기획전: ${banner.headline.join(' ')}`}
    data-banner-id={banner.bannerId} data-banner-slot={banner.slot} data-banner-position={position}>
    {photo && <><img className={styles.photo} src={src} alt="" onError={() => setFailed(src)} /><span className={styles.scrim} aria-hidden="true" /></>}
    <div className={styles.text}>
      {banner.eyebrow && <p className={styles.eyebrow}>{banner.eyebrow}</p>}
      <span className={styles.rule} aria-hidden="true" />
      <h2 className={styles.title}>{banner.headline.map((line, i) => <span key={`${i}-${line}`}>{line}</span>)}</h2>
      {banner.description && <p className={styles.description}>{banner.description}</p>}
      {banner.ctaLabel && <ButtonLink to={banner.linkUrl} variant="secondary" className={styles.cta} onClick={() => trackBannerClick(banner.bannerId, banner.slot, position)}>{banner.ctaLabel} →</ButtonLink>}
    </div>
  </section>
}
