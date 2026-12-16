import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  startTracking,
  trackCopyClick,
  trackCopyImpression,
  trackPageView,
  visitorId,
} from '../src/analytics'

// startTracking 이 쓰는 브라우저 기능만 흉내 낸다. pagehide 로 남은 기록을 보내게 해 본문을 모은다.
const sent: Record<string, unknown>[] = []
const stored = new Map<string, string>()
let pagehide = () => {}
Object.assign(globalThis, {
  window: {
    localStorage: {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => {
        stored.set(k, v)
      },
    },
    setInterval: () => 0,
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'pagehide') pagehide = listener
    },
    fetch: async (_url: string, init: RequestInit) => {
      sent.push(...JSON.parse(String(init.body)).events)
      return new Response(null, { status: 202 })
    },
  },
  document: { addEventListener: () => {} },
})

const flushed = async () => {
  pagehide()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const events = sent.splice(0).filter((e) => String(e.eventType).startsWith('COPY_'))
  return events.map(({ eventType, screen, experimentKey, group, copyId, productId }) => ({
    eventType,
    screen,
    experimentKey,
    group,
    copyId,
    productId,
  }))
}
const copy = (eventType: string, screen: string, group: string, productId: number) => ({
  eventType,
  screen,
  experimentKey: 'benefit-label-v1',
  group,
  copyId: 'free-shipping',
  productId,
})

test('기록이 꺼져 있어도 방문자 ID 는 저장해 같은 값을 주고, 기록을 켜면 그 값을 그대로 쓴다', async () => {
  const before = visitorId()
  assert.match(before, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(visitorId(), before)
  startTracking('http://api.test', () => undefined)
  assert.equal(visitorId(), before)
  trackPageView('/')
  pagehide()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(sent.splice(0)[0].visitorId, before)
})

test('노출은 지금 화면 이름과 실험, 그룹, 문구, 상품을 싣고 한 방문 안에서 상품마다 한 번만 보낸다', async () => {
  trackPageView('/categories/beauty')
  trackCopyImpression('benefit-label-v1', 'B', 'free-shipping', '7')
  trackCopyImpression('benefit-label-v1', 'B', 'free-shipping', '7')
  trackCopyImpression('benefit-label-v1', 'B', 'free-shipping', '8')
  assert.deepEqual(await flushed(), [
    copy('COPY_IMPRESSION', 'OTHER', 'B', 7),
    copy('COPY_IMPRESSION', 'OTHER', 'B', 8),
  ])
})

test('새 화면 방문(PAGE_VIEW)이 생기면 같은 상품도 다시 보낸다', async () => {
  trackPageView('/')
  trackCopyImpression('benefit-label-v1', 'A', 'free-shipping', '9')
  trackPageView('/ranking')
  trackCopyImpression('benefit-label-v1', 'A', 'free-shipping', '9')
  trackCopyImpression('benefit-label-v1', 'A', 'free-shipping', '9')
  assert.deepEqual(await flushed(), [
    copy('COPY_IMPRESSION', 'HOME', 'A', 9),
    copy('COPY_IMPRESSION', 'OTHER', 'A', 9),
  ])
})

test('클릭은 누를 때마다 보낸다', async () => {
  trackPageView('/')
  trackCopyClick('benefit-label-v1', 'B', 'free-shipping', '7')
  trackCopyClick('benefit-label-v1', 'B', 'free-shipping', '7')
  assert.deepEqual(await flushed(), [
    copy('COPY_CLICK', 'HOME', 'B', 7),
    copy('COPY_CLICK', 'HOME', 'B', 7),
  ])
})

test('그룹, 키, 상품 ID 형식이 틀리면 보내지 않고 예외도 내지 않는다', async () => {
  trackPageView('/lives')
  trackPageView('/')
  for (const [key, group, copyId, productId] of [
    ['benefit-label-v1', 'C', 'free-shipping', '7'],
    ['benefit-label-v1', '', 'free-shipping', '7'],
    ['Benefit', 'A', 'free-shipping', '7'],
    ['benefit-label-v1', 'A', '', '7'],
    ['benefit-label-v1', 'A', 'free-shipping', '0'],
    ['benefit-label-v1', 'A', 'free-shipping', 'p-7'],
  ]) {
    trackCopyImpression(key, group, copyId, productId)
    trackCopyClick(key, group, copyId, productId)
  }
  assert.deepEqual(await flushed(), [])
})
