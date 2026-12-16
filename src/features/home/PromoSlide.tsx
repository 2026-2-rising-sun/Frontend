import { trackBannerClick } from '../../analytics'
import { ButtonLink } from '../../components/ui'
import type { Banner } from '../../domain/banners'
import styles from './PromoSlide.module.css'

const TONES = ['berry', 'raspberry', 'plum']

/** 메인 배너 자리(HOME_HERO)의 기획전 배너 한 장. position 은 자리 안에서 1부터 센 순서다. */
export function PromoSlide({ banner, position }: { banner: Banner; position: number }) {
  const tone = TONES.includes(banner.tone) ? banner.tone : 'berry'
  return (
    <section
      className={[styles.promo, styles[tone]].join(' ')}
      aria-label={`기획전: ${banner.headline.join(' ')}`}
      data-banner-id={banner.bannerId}
      data-banner-slot={banner.slot}
      data-banner-position={position}
    >
      <div className={styles.text}>
        {banner.eyebrow && <p className={styles.eyebrow}>{banner.eyebrow}</p>}
        <span className={styles.rule} aria-hidden="true" />
        <h2 className={styles.title}>
          {banner.headline.map((line, i) => (
            <span key={`${i}-${line}`}>{line}</span>
          ))}
        </h2>
        {banner.description && <p className={styles.description}>{banner.description}</p>}
        {banner.ctaLabel && (
          <ButtonLink
            to={banner.linkUrl}
            variant="secondary"
            className={styles.cta}
            onClick={() => trackBannerClick(banner.bannerId, banner.slot, position)}
          >
            {banner.ctaLabel} →
          </ButtonLink>
        )}
      </div>
      <div className={styles.art} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </section>
  )
}
