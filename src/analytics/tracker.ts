/**
 * 행동 기록 함수(Backend#478 초안의 "Frontend 기록 함수").
 * 화면은 track만 부른다. 모아서 보내고, 실패해도 예외를 화면으로 올리지 않는다.
 */

export type Screen = 'HOME' | 'PRODUCT_DETAIL' | 'CART' | 'CHECKOUT' | 'COUPONS' | 'LIVE' | 'OTHER'
export type Entry = 'HOME' | 'LIVE' | 'CART' | 'DIRECT' | 'OTHER'
/** 홈 배너 자리. 앞의 셋은 GET /v1/banners 의 slot, HOME_EXHIBITION 은 Today's Brand 기획전 카드다. */
export type BannerSlot = 'HOME_HERO' | 'HOME_BRAND_TOP' | 'HOME_BRAND_BOTTOM' | 'HOME_EXHIBITION'
/** position 은 자리 안에서 화면에 보인 순서(1~99, 1부터). */
export type BannerProperties = { bannerId: string; slot: BannerSlot; position: number }
/** 상품 카드 문구 A/B(R4). group 은 배정 API 가 준 그룹, productId 는 문구가 붙은 카드의 상품이다. */
export type CopyProperties = {
  experimentKey: string
  group: 'A' | 'B'
  copyId: string
  productId: number
}

/** eventType마다 붙는 항목. */
export interface EventProperties {
  PAGE_VIEW: { referrerScreen?: Screen }
  PRODUCT_DETAIL_VIEW: { productId: number; entry?: Entry }
  PURCHASE_CLICK: { productId: number; action: 'BUY_NOW' | 'ADD_TO_CART'; quantity: number }
  BANNER_IMPRESSION: BannerProperties
  BANNER_CLICK: BannerProperties
  COPY_IMPRESSION: CopyProperties
  COPY_CLICK: CopyProperties
}
export type EventType = keyof EventProperties

type BehaviorEvent = {
  eventId: string
  eventType: EventType
  occurredAt: string
  visitorId: string
  sessionId: string
  screen: Screen
} & Record<string, unknown>
type Queued = { event: BehaviorEvent; attempts: number }
type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>

export const BATCH_SIZE = 20
export const QUEUE_LIMIT = 100
export const FLUSH_INTERVAL_MS = 10_000
export const SESSION_IDLE_MS = 30 * 60_000
const MAX_ATTEMPTS = 2
export const KEEPALIVE_BODY_LIMIT = 16 * 1024
const VISITOR_KEY = 'shoppinglive:analytics:visitor-id'
const SESSION_KEY = 'shoppinglive:analytics:session'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 저장소가 막히면 메모리만 쓴다. */
export function keyValue(storage: KeyValueStorage | null) {
  const memory = new Map<string, string>()
  return {
    read: (key: string) => {
      try {
        return storage?.getItem(key) ?? memory.get(key) ?? null
      } catch {
        return memory.get(key) ?? null
      }
    },
    write: (key: string, value: string) => {
      memory.set(key, value)
      try {
        storage?.setItem(key, value)
      } catch {
        /* 메모리만 쓴다 */
      }
    },
  }
}

/** 브라우저마다 하나. 로그인, 기록 켜짐과 관계없다. 문구 배정(R4)도 이 값으로 사람을 가린다. */
export function visitorIdIn(
  { read, write }: ReturnType<typeof keyValue>,
  uuid: () => string = randomUuid,
): string {
  const saved = read(VISITOR_KEY)
  if (saved && UUID.test(saved)) return saved
  const id = uuid()
  write(VISITOR_KEY, id)
  return id
}

export interface TrackerOptions {
  endpoint: string
  accessToken: () => string | undefined
  fetch: typeof fetch
  storage: KeyValueStorage | null
  now?: () => number
  uuid?: () => string
}

/** randomUUID는 HTTPS와 localhost에서만 있다. HTTP 접속에서도 기록이 사라지지 않게 v4 형식을 직접 만든다. */
export function randomUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** 만료가 지난 토큰은 보내지 않는다. 401 뒤 재전송으로 요청이 두 배가 되는 것을 막는다. */
const expired = (token: string, at: number) => {
  try {
    const exp = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp
    return typeof exp === 'number' && exp * 1000 <= at
  } catch {
    return false
  }
}

export function createTracker({
  endpoint,
  accessToken,
  fetch,
  storage,
  now = Date.now,
  uuid = randomUuid,
}: TrackerOptions) {
  let queue: Queued[] = []
  let sending = false
  /** 일반 전송 중인 묶음. 그 사이 화면이 닫히면 이 묶음도 keepalive로 다시 보낸다(서버가 eventId로 중복을 거른다). */
  let inflight: Queued[] = []
  const store = keyValue(storage)
  const { read, write } = store
  const visitorId = () => visitorIdIn(store, uuid)

  /** 30분 동안 기록이 없으면 새 방문. 탭이 여러 개여도 한 방문이 되도록 localStorage에 둔다. */
  const sessionId = (at: number) => {
    let id: string | undefined
    try {
      const saved = JSON.parse(read(SESSION_KEY) ?? 'null') as {
        id?: string
        lastAt?: number
      } | null
      if (
        saved?.id &&
        UUID.test(saved.id) &&
        typeof saved.lastAt === 'number' &&
        at - saved.lastAt <= SESSION_IDLE_MS
      )
        id = saved.id
    } catch {
      /* 깨진 값은 새 방문으로 본다 */
    }
    id ??= uuid()
    write(SESSION_KEY, JSON.stringify({ id, lastAt: at }))
    return id
  }

  const post = async (events: BehaviorEvent[], keepalive: boolean) => {
    const send = (token: string | undefined) =>
      fetch(endpoint, {
        method: 'POST',
        keepalive,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ events }),
      })
    const current = accessToken()
    const token = current && !expired(current, now()) ? current : undefined
    let response = await send(token)
    // 만료된 토큰 때문에 기록을 잃지 않게 비회원으로 한 번 더 보낸다. 세션은 건드리지 않는다.
    if (response.status === 401 && token) response = await send(undefined)
    return response
  }

  function track<T extends EventType>(
    eventType: T,
    screen: Screen,
    properties: EventProperties[T],
  ): void {
    try {
      const at = now()
      queue.push({
        attempts: 0,
        event: {
          ...properties,
          eventId: uuid(),
          eventType,
          occurredAt: new Date(at).toISOString(),
          visitorId: visitorId(),
          sessionId: sessionId(at),
          screen,
        },
      })
      if (queue.length > QUEUE_LIMIT) queue = queue.slice(queue.length - QUEUE_LIMIT)
      if (queue.length >= BATCH_SIZE) void flush()
    } catch {
      /* 기록 실패는 화면 동작에 영향을 주지 않는다 */
    }
  }

  /** 앞에서부터 최대 20건을 보낸다. 실패한 묶음은 다음 전송에 한 번 더 넣고, 그래도 실패하면 버린다. */
  async function flush(): Promise<void> {
    if (sending || queue.length === 0) return
    sending = true
    const batch = queue.splice(0, BATCH_SIZE)
    inflight = batch
    try {
      const response = await post(
        batch.map((item) => item.event),
        false,
      )
      // 400은 다시 보내도 같으므로 버린다.
      if (!response.ok && response.status !== 400) throw new Error(String(response.status))
    } catch {
      const retry = batch.filter((item) => ++item.attempts < MAX_ATTEMPTS)
      queue = [...retry, ...queue].slice(-QUEUE_LIMIT)
    } finally {
      sending = false
      inflight = []
    }
  }

  /**
   * 화면을 숨기거나 닫을 때. keepalive 본문은 페이지 전체가 64KB를 나눠 쓰므로
   * 가장 최근 20건 한 요청만, 본문 16KB 안에서 보내고 나머지는 버린다(Amplitude SDK와 같은 기준).
   */
  function flushOnHide(): void {
    const all = [...inflight, ...queue]
    if (all.length === 0) return
    const batch = all.slice(-BATCH_SIZE).map((item) => item.event)
    queue = []
    inflight = []
    while (batch.length > 1 && JSON.stringify({ events: batch }).length > KEEPALIVE_BODY_LIMIT)
      batch.shift()
    post(batch, true).catch(() => {
      /* 닫히는 중이라 다시 보내지 않는다 */
    })
  }

  return { track, flush, flushOnHide, visitorId, pending: () => queue.length }
}

export type Tracker = ReturnType<typeof createTracker>
