import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  createTracker,
  KEEPALIVE_BODY_LIMIT,
  randomUuid,
  SESSION_IDLE_MS,
} from '../src/analytics/tracker'
import { resolveTrackingEnabled } from '../src/analytics'

type Call = { body: { events: Record<string, unknown>[] }; auth?: string; keepalive?: boolean }

function setup(statuses: (number | 'network')[] = [], token: string | undefined = undefined) {
  const calls: Call[] = []
  const store = new Map<string, string>()
  let clock = Date.parse('2026-12-10T00:00:00Z')
  let seq = 0
  const tracker = createTracker({
    endpoint: '/api/catalog/v1/behavior-events',
    accessToken: () => token,
    storage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, v)
      },
    },
    now: () => clock,
    uuid: () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`,
    fetch: async (_url, init) => {
      const headers = init?.headers as Record<string, string>
      calls.push({
        body: JSON.parse(String(init?.body)),
        auth: headers.Authorization,
        keepalive: init?.keepalive,
      })
      const status = statuses.shift() ?? 202
      if (status === 'network') throw new TypeError('network')
      return new Response(null, { status })
    },
  })
  return {
    tracker,
    calls,
    store,
    tick: (ms: number) => {
      clock += ms
    },
  }
}

const view = (t: ReturnType<typeof setup>['tracker'], productId = 1) =>
  t.track('PRODUCT_DETAIL_VIEW', 'PRODUCT_DETAIL', { productId })

test('이벤트 ID는 매번 새로 만들고 방문자 ID는 저장해 계속 쓴다', async () => {
  const { tracker, calls } = setup()
  view(tracker, 1)
  view(tracker, 2)
  await tracker.flush()
  const [a, b] = calls[0].body.events
  assert.notEqual(a.eventId, b.eventId)
  assert.equal(a.visitorId, b.visitorId)
  assert.equal(a.sessionId, b.sessionId)
  assert.deepEqual(
    { eventType: a.eventType, screen: a.screen, productId: a.productId },
    { eventType: 'PRODUCT_DETAIL_VIEW', screen: 'PRODUCT_DETAIL', productId: 1 },
  )
})

test('30분 넘게 기록이 없으면 새 방문이 된다', async () => {
  const { tracker, calls, tick } = setup()
  view(tracker)
  tick(SESSION_IDLE_MS)
  view(tracker)
  tick(SESSION_IDLE_MS + 1)
  view(tracker)
  await tracker.flush()
  const [a, b, c] = calls[0].body.events
  assert.equal(a.sessionId, b.sessionId)
  assert.notEqual(b.sessionId, c.sessionId)
  assert.equal(a.visitorId, c.visitorId)
})

test('20건이 모이면 바로 보내고 한 요청은 20건을 넘지 않는다', async () => {
  const { tracker, calls } = setup()
  for (let i = 0; i < 25; i++) view(tracker, i + 1)
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].body.events.length, 20)
  assert.equal(tracker.pending(), 5)
})

test('실패한 묶음은 한 번만 더 보내고 그 뒤엔 버린다', async () => {
  const { tracker, calls } = setup(['network', 500])
  view(tracker)
  await assert.doesNotReject(tracker.flush())
  assert.equal(tracker.pending(), 1)
  await tracker.flush()
  assert.equal(tracker.pending(), 0)
  await tracker.flush()
  assert.equal(calls.length, 2)
})

test('400은 다시 보내지 않는다', async () => {
  const { tracker } = setup([400])
  view(tracker)
  await tracker.flush()
  assert.equal(tracker.pending(), 0)
})

test('큐는 100건까지만 두고 오래된 것부터 버린다', async () => {
  const { tracker, calls } = setup(Array(10).fill('network'))
  for (let i = 0; i < 130; i++) view(tracker, i + 1)
  await new Promise((r) => setTimeout(r, 0))
  assert.ok(tracker.pending() <= 100)
  calls.length = 0
  await tracker.flush()
  assert.notEqual(calls[0].body.events[0].productId, 1)
})

test('401이면 토큰 없이 한 번 다시 보낸다', async () => {
  const { tracker, calls } = setup([401, 202], 'expired')
  view(tracker)
  await tracker.flush()
  assert.deepEqual(
    calls.map((c) => c.auth),
    ['Bearer expired', undefined],
  )
  assert.equal(tracker.pending(), 0)
})

test('화면을 닫을 때는 가장 최근 20건만 keepalive로 보낸다', async () => {
  const { tracker, calls } = setup(Array(5).fill('network'))
  for (let i = 0; i < 19; i++) view(tracker, i + 1)
  for (let i = 19; i < 30; i++)
    tracker.track('PURCHASE_CLICK', 'PRODUCT_DETAIL', {
      productId: i + 1,
      action: 'BUY_NOW',
      quantity: 1,
    })
  await new Promise((r) => setTimeout(r, 0))
  calls.length = 0
  tracker.flushOnHide()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(calls.length, 1)
  assert.equal(calls[0].keepalive, true)
  assert.equal(calls[0].body.events.at(-1)?.productId, 30)
  assert.ok(calls[0].body.events.length <= 20)
  assert.equal(tracker.pending(), 0)
})

test('닫을 때 본문이 16KB를 넘으면 오래된 것부터 줄인다', async () => {
  const { tracker, calls } = setup()
  for (let i = 0; i < 19; i++)
    tracker.track('PAGE_VIEW', 'HOME', { referrerScreen: 'OTHER', pad: 'x'.repeat(1500) } as never)
  tracker.flushOnHide()
  await new Promise((r) => setTimeout(r, 0))
  assert.ok(JSON.stringify(calls[0].body).length <= KEEPALIVE_BODY_LIMIT)
  assert.ok(calls[0].body.events.length < 19)
})

test('만료가 지난 토큰은 처음부터 붙이지 않는다', async () => {
  const exp = Date.parse('2026-12-10T00:00:00Z') / 1000 - 1
  const jwt = `x.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.y`
  const { tracker, calls } = setup([], jwt)
  view(tracker)
  await tracker.flush()
  assert.deepEqual(
    calls.map((c) => c.auth),
    [undefined],
  )
})

test('보내는 중에 화면이 닫히면 그 묶음도 keepalive로 보낸다', async () => {
  const { tracker, calls } = setup()
  view(tracker, 1)
  const sending = tracker.flush()
  view(tracker, 2)
  tracker.flushOnHide()
  await sending
  const last = calls.at(-1)!
  assert.equal(last.keepalive, true)
  assert.deepEqual(
    last.body.events.map((e) => e.productId),
    [1, 2],
  )
})

test('randomUUID가 없어도 v4 형식 ID를 만든다', () => {
  const original = crypto.randomUUID
  Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
  try {
    assert.match(
      randomUuid(),
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  } finally {
    Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true })
  }
})

test('저장소가 막혀도 기록은 예외 없이 쌓인다', async () => {
  const tracker = createTracker({
    endpoint: '/x',
    accessToken: () => undefined,
    fetch: async () => new Response(null, { status: 202 }),
    storage: {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    },
  })
  assert.doesNotThrow(() => tracker.track('PAGE_VIEW', 'HOME', {}))
  assert.equal(tracker.pending(), 1)
})

test('기록 스위치는 정확히 true일 때만 켜진다', () => {
  assert.equal(resolveTrackingEnabled(undefined), false)
  assert.equal(resolveTrackingEnabled('TRUE'), false)
  assert.equal(resolveTrackingEnabled('true'), true)
})
