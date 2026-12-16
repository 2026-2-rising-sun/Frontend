import { useEffect } from 'react'
import { trackBannerImpression } from '../../analytics'

const VISIBLE_RATIO = 0.5
const VISIBLE_MS = 1000

/**
 * 배너 노출 기록. 요소(또는 그 안)의 data-banner-id, data-banner-slot, data-banner-position 을 읽어,
 * 절반 이상이 1초 넘게 보이면 trackBannerImpression 을 부른다. 1초 전에 벗어나면 취소한다.
 * 한 방문 안의 중복은 trackBannerImpression 이 거른다. 배너 표시가 없거나 관찰할 수 없으면 아무것도 하지 않는다.
 */
export function useBannerImpression(element: Element | null) {
  useEffect(() => {
    const target = element?.matches('[data-banner-id]')
      ? element
      : element?.querySelector('[data-banner-id]')
    if (!(target instanceof HTMLElement) || typeof IntersectionObserver === 'undefined') return
    const { bannerId = '', bannerSlot = '', bannerPosition } = target.dataset
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer)
        if (entry.isIntersecting && entry.intersectionRatio >= VISIBLE_RATIO)
          timer = setTimeout(
            () => trackBannerImpression(bannerId, bannerSlot, Number(bannerPosition)),
            VISIBLE_MS,
          )
      },
      { threshold: VISIBLE_RATIO },
    )
    observer.observe(target)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [element])
}
