import { BANNER_SLOTS, isBannerSlot, type Banner, type BannersPort } from '../../domain/banners'
import type { HttpClient } from './client'

export type BannerDto = Omit<
  Banner,
  'slot' | 'eyebrow' | 'description' | 'tags' | 'art' | 'imageUrl' | 'ctaLabel'
> & {
  slot: string
  eyebrow?: string | null
  description?: string | null
  tags?: string[] | null
  art?: string[] | null
  imageUrl?: string | null
  ctaLabel?: string | null
}

/** 앱 안 경로만 링크로 쓴다. `javascript:`, 외부 주소(`https:`, `//`)는 받지 않는다. */
const isAppPath = (url: unknown): url is string =>
  typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\')

/**
 * 서버 배너를 화면 모양으로 바꾼다. 모르는 자리, 제목이 없는 배너, 앱 밖으로 가는 링크는 빼고,
 * 자리 순서, displayOrder, bannerId 순으로 다시 정렬한다(서버 순서에 기대지 않는다).
 */
export function banners(items: BannerDto[]): Banner[] {
  return items
    .filter(
      (item): item is BannerDto & { slot: Banner['slot'] } =>
        isBannerSlot(item.slot) && item.headline?.length > 0 && isAppPath(item.linkUrl),
    )
    .map((item) => ({
      ...item,
      eyebrow: item.eyebrow ?? null,
      description: item.description ?? null,
      tags: item.tags ?? [],
      art: item.art ?? [],
      imageUrl: item.imageUrl ?? null,
      ctaLabel: item.ctaLabel ?? null,
    }))
    .toSorted(
      (a, b) =>
        BANNER_SLOTS.indexOf(a.slot) - BANNER_SLOTS.indexOf(b.slot) ||
        a.displayOrder - b.displayOrder ||
        a.bannerId.localeCompare(b.bannerId),
    )
}

/** 홈 배너는 카탈로그가 관리하고 로그인 없이 본다. */
export function createBanners(publicRequest: HttpClient): BannersPort {
  return { current: async () => banners(await publicRequest<BannerDto[]>('/catalog/v1/banners')) }
}
