import { useState } from 'react'
import { Link } from 'react-router-dom'
import { trackBannerClick } from '../../analytics'
import { ChevronRightIcon } from '../../components/icons'
import type { Banner } from '../../domain/banners'
import { useBannerImpression } from './useBannerImpression'
import styles from './BrandBanner.module.css'

const TONES = ['sand', 'fog']

/**
 * 섹션 사이 브랜드 띠 배너(HOME_BRAND_TOP, HOME_BRAND_BOTTOM). 왼쪽에 그림, 오른쪽에 문구와 해시태그가 있고,
 * 누르면 linkUrl(브랜드 상품 검색)로 간다. 제목 첫 줄이 브랜드 이름이다.
 */
export function BrandBanner({ banner, position }: { banner: Banner; position: number }) {
  const tone = TONES.includes(banner.tone) ? banner.tone : 'sand'
  const [element, setElement] = useState<HTMLElement | null>(null)
  useBannerImpression(element)
  return (
    <aside
      ref={setElement}
      className={styles.banner}
      aria-label="브랜드 광고"
      data-banner-id={banner.bannerId}
      data-banner-slot={banner.slot}
      data-banner-position={position}
    >
      <Link
        to={banner.linkUrl}
        className={[styles.link, styles[tone]].join(' ')}
        onClick={() => trackBannerClick(banner.bannerId, banner.slot, position)}
      >
        <span className={styles.art} aria-hidden="true">
          {banner.art.map((emoji, i) => (
            <span key={`${i}-${emoji}`}>{emoji}</span>
          ))}
        </span>
        <span className={styles.text}>
          <span className={styles.title}>
            {banner.eyebrow && `${banner.eyebrow} `}
            <strong>{banner.headline.join(' ')}</strong>
          </span>
          <span className={styles.tags}>
            {banner.tags.map((tag, i) => (
              <span key={`${i}-${tag}`}>#{tag}</span>
            ))}
          </span>
        </span>
        <ChevronRightIcon size={28} className={styles.arrow} aria-hidden="true" />
      </Link>
    </aside>
  )
}
