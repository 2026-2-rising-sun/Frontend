import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  startTracking,
  trackBannerClick,
  trackBannerImpression,
  trackPageView,
} from '../src/analytics'

// startTracking 이 쓰는 브라우저 기능만 흉내 낸다. pagehide 로 남은 기록을 보내게 해 본문을 모은다.
const sent: Record<string, unknown>[] = []
let pagehide = () => {}
Object.assign(globalThis, {
  window: {
    localStorage: null,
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
startTracking('http://api.test', () => undefined)

const flushed = async () => {
  pagehide()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const events = sent.splice(0).filter((e) => String(e.eventType).startsWith('BANNER_'))
  return events.map(({ eventType, screen, bannerId, slot, position }) => ({
    eventType,
    screen,
    bannerId,
    slot,
    position,
  }))
}

test('한 화면 방문 안에서 배너마다 노출은 한 번만 보낸다', async () => {
  trackPageView('/')
  trackBannerImpression('sugyeol', 'HOME_BRAND_TOP', 1)
  trackBannerImpression('sugyeol', 'HOME_BRAND_TOP', 1)
  trackBannerImpression('7', 'HOME_EXHIBITION', 3)
  trackBannerImpression('7', 'HOME_EXHIBITION', 3)
  assert.deepEqual(await flushed(), [
    {
      eventType: 'BANNER_IMPRESSION',
      screen: 'HOME',
      bannerId: 'sugyeol',
      slot: 'HOME_BRAND_TOP',
      position: 1,
    },
    {
      eventType: 'BANNER_IMPRESSION',
      screen: 'HOME',
      bannerId: '7',
      slot: 'HOME_EXHIBITION',
      position: 3,
    },
  ])
})

test('같은 ID라도 자리가 다르면 다른 배너로 센다', async () => {
  trackPageView('/')
  trackBannerImpression('spring', 'HOME_HERO', 2)
  trackBannerImpression('spring', 'HOME_BRAND_BOTTOM', 1)
  assert.deepEqual(
    (await flushed()).map((e) => e.slot),
    ['HOME_HERO', 'HOME_BRAND_BOTTOM'],
  )
})

test('새 화면 방문(PAGE_VIEW)이 생기면 다시 보낸다', async () => {
  trackPageView('/')
  trackBannerImpression('reset-check', 'HOME_BRAND_TOP', 1)
  trackPageView('/products/7')
  trackPageView('/')
  trackBannerImpression('reset-check', 'HOME_BRAND_TOP', 1)
  trackBannerImpression('reset-check', 'HOME_BRAND_TOP', 1)
  assert.equal((await flushed()).length, 2)
})

test('ID 형식, 자리, 순서가 틀리면 보내지 않고 예외도 내지 않는다', async () => {
  trackPageView('/lives')
  trackPageView('/')
  for (const [id, slot, position] of [
    ['Sugyeol', 'HOME_HERO', 1],
    ['-a', 'HOME_HERO', 1],
    ['', 'HOME_HERO', 1],
    ['a'.repeat(65), 'HOME_HERO', 1],
    ['ok', 'HOME_SIDE', 1],
    ['ok', 'HOME_HERO', 0],
    ['ok', 'HOME_HERO', 100],
    ['ok', 'HOME_HERO', Number.NaN],
  ] as const) {
    trackBannerImpression(id, slot, position)
    trackBannerClick(id, slot, position)
  }
  assert.deepEqual(await flushed(), [])
})

test('클릭은 배너 ID, 자리, 순서를 싣고 누를 때마다 보낸다', async () => {
  trackPageView('/')
  trackBannerClick('7', 'HOME_EXHIBITION', 3)
  trackBannerClick('7', 'HOME_EXHIBITION', 3)
  const click = {
    eventType: 'BANNER_CLICK',
    screen: 'HOME',
    bannerId: '7',
    slot: 'HOME_EXHIBITION',
    position: 3,
  }
  assert.deepEqual(await flushed(), [click, click])
})
