import { createTracker, FLUSH_INTERVAL_MS, type EventProperties, type EventType, type Screen, type Tracker } from './tracker'

export type { Entry, EventProperties, EventType, Screen } from './tracker'

let tracker: Tracker | undefined

/** 값이 정확히 'true'일 때만 켠다. 수집 API(Backend#479)가 생기기 전과 Playwright 회귀는 꺼 둔다. */
export const resolveTrackingEnabled = (value: string | undefined) => value === 'true'

/** 앱 시작 때 한 번 부른다. 꺼져 있으면 track은 아무것도 하지 않는다. */
export function startTracking(baseUrl: string, accessToken: () => string | undefined) {
  if (tracker) return
  let storage: Storage | null = null
  try { storage = window.localStorage } catch { /* 저장소가 막히면 메모리만 쓴다 */ }
  const endpoint = `${baseUrl.replace(/\/$/, '')}/catalog/v1/behavior-events`
  const started = createTracker({ endpoint, accessToken, fetch: (...args) => window.fetch(...args), storage })
  tracker = started
  window.setInterval(() => { void started.flush() }, FLUSH_INTERVAL_MS)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') started.flushOnHide() })
  window.addEventListener('pagehide', () => started.flushOnHide())
}

/** 모든 화면이 쓰는 기록 함수. 실패해도 화면 동작을 막지 않는다. */
export function track<T extends EventType>(eventType: T, screen: Screen, properties: EventProperties[T]): void {
  tracker?.track(eventType, screen, properties)
}
