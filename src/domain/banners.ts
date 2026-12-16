/** 홈 배너 자리. 화면 위에서부터의 순서다. */
export const BANNER_SLOTS = ['HOME_HERO', 'HOME_BRAND_TOP', 'HOME_BRAND_BOTTOM'] as const
export type BannerSlot = (typeof BANNER_SLOTS)[number]
export const isBannerSlot = (value: unknown): value is BannerSlot =>
  BANNER_SLOTS.includes(value as BannerSlot)

/**
 * 홈 배너. 카탈로그가 게시 기간 안의 배너를 자리마다 준다.
 * HOME_HERO 는 메인 배너(방송 슬라이드 뒤), HOME_BRAND_TOP, HOME_BRAND_BOTTOM 은 섹션 사이 브랜드 띠 배너다.
 * bannerId 와 slot 은 배너 노출, 클릭 행동 로그에 그대로 싣는다.
 */
export interface Banner {
  bannerId: string
  slot: BannerSlot
  /** 같은 자리 안의 순서. 작을수록 먼저 */
  displayOrder: number
  /** 제목 앞 작은 문구. 메인 배너는 머리말(예: 오특), 브랜드 배너는 브랜드 앞 문구 */
  eyebrow: string | null
  /** 줄바꿈은 배열 원소로 나눈다. 브랜드 배너는 브랜드 이름이다. 항상 한 줄 이상 */
  headline: string[]
  description: string | null
  /** 해시태그(# 없이) */
  tags: string[]
  /** 그림 대신 쓰는 이모지 */
  art: string[]
  imageUrl: string | null
  /** 누르면 가는 화면 경로 */
  linkUrl: string
  /** 버튼 문구. 없으면 버튼을 그리지 않는다 */
  ctaLabel: string | null
  /** 바탕색 이름. 화면이 모르는 값이면 자리의 기본색을 쓴다 */
  tone: string
}

export interface BannersPort {
  /** 지금 걸린 배너. 자리 순서, 같은 자리 안에서는 displayOrder 순서다 */
  current(): Promise<Banner[]>
}
