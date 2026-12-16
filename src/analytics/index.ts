import { entryOf, screenOf } from './screens'
import {
  createTracker,
  FLUSH_INTERVAL_MS,
  keyValue,
  visitorIdIn,
  type BannerSlot,
  type CopyProperties,
  type EventProperties,
  type EventType,
  type Screen,
  type Tracker,
} from './tracker'

export type {
  BannerSlot,
  CopyProperties,
  Entry,
  EventProperties,
  EventType,
  Screen,
} from './tracker'

let tracker: Tracker | undefined

/** 값이 정확히 'true'일 때만 켠다. 수집 API(Backend#479)가 생기기 전과 Playwright 회귀는 꺼 둔다. */
export const resolveTrackingEnabled = (value: string | undefined) => value === 'true'

/** 앱 시작 때 한 번 부른다. 꺼져 있으면 track은 아무것도 하지 않는다. */
export function startTracking(baseUrl: string, accessToken: () => string | undefined) {
  if (tracker) return
  let storage: Storage | null = null
  try {
    storage = window.localStorage
  } catch {
    /* 저장소가 막히면 메모리만 쓴다 */
  }
  const endpoint = `${baseUrl.replace(/\/$/, '')}/catalog/v1/behavior-events`
  const started = createTracker({
    endpoint,
    accessToken,
    fetch: (...args) => window.fetch(...args),
    storage,
  })
  tracker = started
  window.setInterval(() => {
    void started.flush()
  }, FLUSH_INTERVAL_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') started.flushOnHide()
  })
  window.addEventListener('pagehide', () => started.flushOnHide())
}

let idStore: ReturnType<typeof keyValue> | undefined

/** 이 브라우저의 방문자 ID. 기록이 꺼져 있어도 같은 저장소의 같은 값을 준다(문구 배정에 쓴다). */
export function visitorId(): string {
  if (tracker) return tracker.visitorId()
  if (!idStore) {
    let storage: Storage | null = null
    try {
      storage = window.localStorage
    } catch {
      /* 저장소가 막히면 메모리만 쓴다 */
    }
    idStore = keyValue(storage)
  }
  return visitorIdIn(idStore)
}

/** 모든 화면이 쓰는 기록 함수. 실패해도 화면 동작을 막지 않는다. */
export function track<T extends EventType>(
  eventType: T,
  screen: Screen,
  properties: EventProperties[T],
): void {
  tracker?.track(eventType, screen, properties)
}

let currentPath: string | undefined
let currentScreen: Screen | undefined
let previousScreen: Screen | undefined

/** 구매자 화면에 들어올 때 부른다. 같은 경로를 다시 그리면 보내지 않는다. 검색어와 전체 URL은 보내지 않는다. */
export function trackPageView(pathname: string): void {
  if (pathname === currentPath) return
  const screen = screenOf(pathname)
  track('PAGE_VIEW', screen, currentScreen ? { referrerScreen: currentScreen } : {})
  previousScreen = currentScreen
  currentScreen = screen
  currentPath = pathname
  seenBanners.clear()
  seenCopies.clear()
}

/** 판매자 화면에 들어오면 부른다. 구매자 화면으로 돌아왔을 때 같은 경로여도 방문으로 세고, 직전 화면은 없음으로 본다. */
export function resetPageView(): void {
  currentPath = undefined
  currentScreen = undefined
  previousScreen = undefined
  seenBanners.clear()
  seenCopies.clear()
}

/** 수집 API는 양의 정수 상품 ID만 받는다. 아니면 보내지 않는다. */
const numericId = (productId: string) =>
  /^[1-9]\d*$/.test(productId) ? Number(productId) : undefined

/** 상품 상세 데이터를 받아 화면에 보였을 때 부른다. */
export function trackProductView(productId: string): void {
  const id = numericId(productId)
  if (id)
    track('PRODUCT_DETAIL_VIEW', 'PRODUCT_DETAIL', {
      productId: id,
      entry: entryOf(previousScreen),
    })
}

/** 상품 상세의 바로 구매, 장바구니 담기(성공했을 때만). */
export function trackPurchaseClick(
  productId: string,
  action: 'BUY_NOW' | 'ADD_TO_CART',
  quantity: number,
): void {
  const id = numericId(productId)
  if (id) track('PURCHASE_CLICK', 'PRODUCT_DETAIL', { productId: id, action, quantity })
}

/** 이번 화면 방문(PAGE_VIEW 하나)에서 노출을 보낸 배너. `${slot}:${bannerId}` */
const seenBanners = new Set<string>()
const SLOTS: readonly BannerSlot[] = [
  'HOME_HERO',
  'HOME_BRAND_TOP',
  'HOME_BRAND_BOTTOM',
  'HOME_EXHIBITION',
]

/** 수집 API가 받는 배너 항목만 만든다. 형식이 틀리면 보내지 않는다. */
const bannerOf = (bannerId: string, slot: string, position: number) =>
  /^[a-z0-9][a-z0-9-]{0,63}$/.test(bannerId) &&
  SLOTS.includes(slot as BannerSlot) &&
  Number.isInteger(position) &&
  position >= 1 &&
  position <= 99
    ? { bannerId, slot: slot as BannerSlot, position }
    : undefined

/** 홈 배너의 절반 이상이 1초 넘게 보였을 때 부른다. 한 화면 방문 안에서 배너마다 한 번만 보낸다. */
export function trackBannerImpression(bannerId: string, slot: string, position: number): void {
  const banner = bannerOf(bannerId, slot, position)
  const key = `${slot}:${bannerId}`
  if (!banner || seenBanners.has(key)) return
  seenBanners.add(key)
  track('BANNER_IMPRESSION', 'HOME', banner)
}

/** 홈 배너를 눌렀을 때 부른다. */
export function trackBannerClick(bannerId: string, slot: string, position: number): void {
  const banner = bannerOf(bannerId, slot, position)
  if (banner) track('BANNER_CLICK', 'HOME', banner)
}

/** 이번 화면 방문(PAGE_VIEW 하나)에서 노출을 보낸 문구. `${experimentKey}:${productId}` */
const seenCopies = new Set<string>()
const KEY = /^[a-z0-9][a-z0-9-]{0,63}$/

/** 수집 API가 받는 문구 항목만 만든다. 형식이 틀리면 보내지 않는다. */
const copyOf = (
  experimentKey: string,
  group: string,
  copyId: string,
  productId: string,
): CopyProperties | undefined => {
  const id = numericId(productId)
  return id && KEY.test(experimentKey) && KEY.test(copyId) && (group === 'A' || group === 'B')
    ? { experimentKey, group, copyId, productId: id }
    : undefined
}

/** 문구가 붙은 상품 카드의 절반 이상이 1초 넘게 보였을 때 부른다. 한 화면 방문 안에서 실험, 상품마다 한 번만 보낸다. */
export function trackCopyImpression(
  experimentKey: string,
  group: string,
  copyId: string,
  productId: string,
): void {
  const copy = copyOf(experimentKey, group, copyId, productId)
  const key = `${experimentKey}:${productId}`
  if (!copy || seenCopies.has(key)) return
  seenCopies.add(key)
  track('COPY_IMPRESSION', currentScreen ?? 'OTHER', copy)
}

/** 문구가 붙은 상품 카드를 눌러 상품 상세로 갈 때 부른다. */
export function trackCopyClick(
  experimentKey: string,
  group: string,
  copyId: string,
  productId: string,
): void {
  const copy = copyOf(experimentKey, group, copyId, productId)
  if (copy) track('COPY_CLICK', currentScreen ?? 'OTHER', copy)
}
