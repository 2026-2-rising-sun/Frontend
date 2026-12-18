import type { IncomingMessage } from 'node:http'
import { BANNER_PHOTOS } from '../src/features/home/bannerPhotos.ts'
import type { MockReply } from './mockServer.ts'

// 홈 배너(GET /catalog/v1/banners). Backend catalog V10__home_banners.sql 의 기본 배너와 같은 값이다.
// 로컬 모의 서버와 UI 테스트가 같은 홈을 보도록 둘 다 이 목록을 쓴다.

const content = {
  'promo-today': { eyebrow: '오특', headline: ['오늘만 만나는', '라이브 특가'], description: '오늘 진행하는 라이브를 한곳에 모았어요.', tags: [], art: [], imageUrl: null, linkUrl: '/today', ctaLabel: '오늘의 라이브 보기', tone: 'berry' },
  'promo-sale': { eyebrow: '세일', headline: ['쿠폰 받고', '더 가볍게 쇼핑'], description: '지금 쿠폰 할인을 받을 수 있는 상품이에요.', tags: [], art: [], imageUrl: null, linkUrl: '/sale', ctaLabel: '세일 상품 보기', tone: 'raspberry' },
  'promo-ranking': { eyebrow: '랭킹', headline: ['지금 BERRY ON에서', '주목 받는 상품'], description: '카테고리별 순위를 한눈에 확인하세요.', tags: [], art: [], imageUrl: null, linkUrl: '/ranking', ctaLabel: '랭킹 보기', tone: 'plum' },
  sugyeol: { eyebrow: '단계별 피부 보습,', headline: ['소담결'], description: null, tags: ['수분케어', '보습케어', '시카케어'], art: ['🧴', '🌿', '🧼'], imageUrl: null, linkUrl: '/categories/beauty?brand=%EC%86%8C%EB%8B%B4%EA%B2%B0', ctaLabel: null, tone: 'sand' },
  cozyhome: { eyebrow: '포근한 겨울 침실,', headline: ['모노하우스'], description: null, tags: ['극세사이불', '무드등', '수면양말'], art: ['🛏️', '🕯️', '🧸'], imageUrl: null, linkUrl: '/categories/living?brand=%EB%AA%A8%EB%85%B8%ED%95%98%EC%9A%B0%EC%8A%A4', ctaLabel: null, tone: 'fog' },
}
type BannerId = keyof typeof content
const banner = (bannerId: BannerId, slot: string, displayOrder: number) => ({ bannerId, slot, displayOrder, ...content[bannerId], imageUrl: BANNER_PHOTOS[bannerId] ?? null })

/** 브랜드 광고 자리 바꿈의 기준. 2026-12-07(월) 0시(한국 시간)부터 한 주씩 */
const ROTATION_START = Date.parse('2026-12-07T00:00:00+09:00')
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * 지금 걸린 배너. 응답 순서는 Backend 처럼 slot 이름, displayOrder, bannerId 오름차순이다.
 * 브랜드 광고 둘은 매주 월요일 0시(한국 시간)에 상단, 하단을 맞바꾼다. 짝수 주(첫 주 포함)는 소담결이 상단이다.
 * Backend 는 게시 기간(52주) 밖이면 배너를 주지 않지만, 모의 서버는 기간 밖에서도 같은 규칙으로 계속 준다.
 */
export function homeBanners(now = Date.now()) {
  const even = Math.floor((now - ROTATION_START) / WEEK_MS) % 2 === 0
  const [top, bottom]: BannerId[] = even ? ['sugyeol', 'cozyhome'] : ['cozyhome', 'sugyeol']
  return [
    banner(bottom, 'HOME_BRAND_BOTTOM', 1),
    banner(top, 'HOME_BRAND_TOP', 1),
    banner('promo-today', 'HOME_HERO', 1),
    banner('promo-sale', 'HOME_HERO', 2),
    banner('promo-ranking', 'HOME_HERO', 3),
  ]
}

/** GET /v1/banners 에 답한다. */
export function bannerMock() {
  return (url: URL, req: IncomingMessage): MockReply | undefined => {
    if (req.method === 'GET' && url.pathname === '/v1/banners') return { body: homeBanners() }
  }
}
