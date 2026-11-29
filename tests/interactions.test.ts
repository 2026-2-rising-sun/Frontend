import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createHttpApi } from '../src/api/http'
import type { Api } from '../src/domain/ports'
import { loadDismissedPromotions, onceVisible, reportInteraction, saveDismissedPromotions } from '../src/features/live/interactions'
import { browserViewerId } from '../src/lib/viewerId'

Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
const memory = () => { const values = new Map<string, string>(); return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v) }, removeItem: (k: string) => { values.delete(k) } } }
const envelope = (data: unknown, status = 200) => new Response(JSON.stringify({ success: true, data, error: null }), { status })
type Call = { path: string; method?: string; headers: Headers; body: unknown; keepalive?: boolean }
const record = (calls: Call[], init?: RequestInit, input?: unknown) => calls.push({ path: new URL(String(input)).pathname, method: init?.method, headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : undefined, keepalive: init?.keepalive })

test('시청자 ID는 저장소에 보관되어 heartbeat와 상호작용이 같은 값을 쓴다', () => {
  Object.assign(globalThis, { localStorage: memory() })
  const first = browserViewerId()
  assert.match(first, /^[0-9a-f-]{36}$/)
  assert.equal(browserViewerId(), first)
  const sent: string[] = []
  const api = { lives: { trackInteraction: async (_: string, input: { viewerId: string }) => { sent.push(input.viewerId) } } } as unknown as Api
  reportInteraction(api, '42', { type: 'PRODUCT_IMPRESSION', productId: 1 })
  assert.deepEqual(sent, [first])
  Object.assign(globalThis, { localStorage: { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } } })
  assert.equal(browserViewerId(), browserViewerId())
})

test('상호작용 어댑터: 비로그인은 토큰 없이, 로그인은 토큰과 keepalive로 보내고 실패는 삼킨다', async () => {
  const calls: Call[] = []
  let status = 202
  globalThis.fetch = async (input, init) => {
    record(calls, init, input)
    const path = new URL(String(input)).pathname
    if (path.endsWith('/auth/login')) return envelope({ accessToken: 'signed-token', refreshToken: 'r' })
    if (path.endsWith('/members/me')) return envelope({ memberId: 'm', email: 'u@local.test', displayName: 'u', roles: ['USER'] })
    if (path.endsWith('/interactions')) return status === 202 ? new Response(null, { status }) : new Response('{}', { status })
    return envelope({ broadcastId: 42, total: 1 })
  }
  const api = createHttpApi('/api', true)
  const input = { viewerId: 'a9f6fcf3-cd00-4a79-8dff-55047b090077', type: 'PRODUCT_BUY_CLICK', productId: 12 } as const
  await api.lives.trackInteraction('42', input)
  assert.equal(calls[0].path, '/api/live/v1/broadcasts/42/interactions')
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].headers.get('Authorization'), null)
  assert.equal(calls[0].keepalive, true)
  assert.deepEqual(calls[0].body, input)

  await api.auth.login('user', 'user')
  calls.length = 0
  await api.lives.trackInteraction('42', input)
  assert.equal(calls[0].headers.get('Authorization'), 'Bearer signed-token')
  await api.lives.heartbeatViewer('42', input.viewerId)
  assert.equal(calls[1].headers.get('Authorization'), 'Bearer signed-token')

  for (const failure of [500, 400, 401]) {
    status = failure
    await api.lives.trackInteraction('42', input) // 예외 없이 끝나야 한다
  }
  assert.ok(api.auth.getSession(), '상호작용 401이 로그인 세션을 지우면 안 된다')
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await api.lives.trackInteraction('42', input)
})

test('로그인 상태의 상호작용은 토큰 거절(401)일 때만 익명으로 다시 보내고 그 밖의 실패는 다시 보내지 않는다', async () => {
  const calls: Call[] = []
  let failure: number | 'offline' = 401
  globalThis.fetch = async (input, init) => {
    const path = new URL(String(input)).pathname
    if (path.endsWith('/auth/login')) return envelope({ accessToken: 'token', refreshToken: 'r' })
    if (path.endsWith('/members/me')) return envelope({ memberId: 'm', email: 'u@local.test', displayName: 'u', roles: ['USER'] })
    record(calls, init, input)
    if (!new Headers(init?.headers).has('Authorization')) return new Response(null, { status: 202 })
    if (failure === 'offline') throw new TypeError('offline')
    return new Response('{}', { status: failure })
  }
  const api = createHttpApi('/api', true)
  await api.auth.login('user', 'user')
  const input = { viewerId: 'a9f6fcf3-cd00-4a79-8dff-55047b090077', type: 'SHARE' } as const

  await api.lives.trackInteraction('42', input)
  assert.deepEqual(calls.map(call => call.headers.get('Authorization')), ['Bearer token', null])
  assert.deepEqual(calls[1].body, input)
  assert.equal(calls[1].keepalive, true)

  for (const next of ['offline', 503, 500, 403, 400] as const) {
    failure = next
    calls.length = 0
    await api.lives.trackInteraction('42', input) // 예외 없이 끝나야 한다
    assert.equal(calls.length, 1, `${next} 실패는 다시 보내면 안 된다`)
  }
  assert.ok(api.auth.getSession())
})

test('토큰이 거절되면 heartbeat는 토큰 없이 한 번 더 보내고 세션은 유지한다', async () => {
  const calls: Call[] = []
  globalThis.fetch = async (input, init) => {
    record(calls, init, input)
    const path = new URL(String(input)).pathname
    if (path.endsWith('/auth/login')) return envelope({ accessToken: 'stale', refreshToken: 'r' })
    if (path.endsWith('/members/me')) return envelope({ memberId: 'm', email: 'u@local.test', displayName: 'u', roles: ['USER'] })
    if (new Headers(init?.headers).has('Authorization')) return new Response(JSON.stringify({ code: 'UNAUTHORIZED', message: 'x' }), { status: 401 })
    return envelope({ broadcastId: 42, total: 3 })
  }
  const api = createHttpApi('/api', true)
  await api.auth.login('user', 'user')
  calls.length = 0
  const result = await api.lives.heartbeatViewer('42', 'a9f6fcf3-cd00-4a79-8dff-55047b090077')
  assert.equal(result.total, 3)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].headers.get('Authorization'), null)
  assert.ok(api.auth.getSession())
})

test('Member 세션 확인 불가(503)면 heartbeat는 토큰 없이 다시 보내고, 요청 자체 오류(409)는 다시 보내지 않는다', async () => {
  const calls: Call[] = []
  let authorizedStatus = 503
  globalThis.fetch = async (input, init) => {
    record(calls, init, input)
    const path = new URL(String(input)).pathname
    if (path.endsWith('/auth/login')) return envelope({ accessToken: 'token', refreshToken: 'r' })
    if (path.endsWith('/members/me')) return envelope({ memberId: 'm', email: 'u@local.test', displayName: 'u', roles: ['USER'] })
    if (new Headers(init?.headers).has('Authorization')) return new Response(JSON.stringify({ code: authorizedStatus === 503 ? 'SERVICE_UNAVAILABLE' : 'CONFLICT', message: 'x' }), { status: authorizedStatus })
    return envelope({ broadcastId: 42, total: 5 })
  }
  const api = createHttpApi('/api', true)
  await api.auth.login('user', 'user')
  calls.length = 0
  const result = await api.lives.heartbeatViewer('42', 'a9f6fcf3-cd00-4a79-8dff-55047b090077')
  assert.equal(result.total, 5)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].headers.get('Authorization'), null)
  assert.ok(api.auth.getSession())

  authorizedStatus = 409
  calls.length = 0
  await assert.rejects(api.lives.heartbeatViewer('42', 'a9f6fcf3-cd00-4a79-8dff-55047b090077'))
  assert.equal(calls.length, 1)
})

test('노출은 절반 이상 보일 때 한 번만 전송하고 옵저버가 없으면 바로 전송한다', () => {
  let observed: ((entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) | undefined
  let disconnected = 0
  let threshold: number | undefined
  class FakeObserver { constructor(cb: typeof observed, options: IntersectionObserverInit) { observed = cb; threshold = options.threshold as number } observe() {} disconnect() { disconnected++ } }
  let count = 0
  onceVisible({} as Element, () => count++, FakeObserver as unknown as typeof IntersectionObserver)
  assert.equal(threshold, 0.5)
  observed?.([{ isIntersecting: true, intersectionRatio: 0.3 }])
  assert.equal(count, 0)
  observed?.([{ isIntersecting: true, intersectionRatio: 0.6 }])
  assert.equal(count, 1)
  assert.equal(disconnected, 1)
  onceVisible({} as Element, () => count++, undefined)
  assert.equal(count, 2)
  assert.equal(onceVisible(null, () => count++, undefined)(), undefined)
  assert.equal(count, 2)
})

test('클릭·닫기 전송 실패는 삼키고 호출 쪽 예외로 번지지 않는다', async () => {
  Object.assign(globalThis, { localStorage: memory() })
  const throwing = { lives: { trackInteraction: () => { throw new Error('sync') } } } as unknown as Api
  const rejecting = { lives: { trackInteraction: () => Promise.reject(new Error('async')) } } as unknown as Api
  assert.doesNotThrow(() => reportInteraction(throwing, '42', { type: 'PROMOTION_CLOSE', promotionId: 7 }))
  assert.doesNotThrow(() => reportInteraction(rejecting, '42', { type: 'PROMOTION_CLICK', promotionId: 7 }))
  await new Promise(resolve => setTimeout(resolve, 0)) // 처리되지 않은 거부가 없어야 한다
})

test('닫은 프로모션은 방송별로 sessionStorage에 남고 저장소 실패는 빈 목록이다', () => {
  const storage = memory()
  assert.deepEqual(loadDismissedPromotions('42', storage), [])
  saveDismissedPromotions('42', ['7', '9'], storage)
  assert.deepEqual(loadDismissedPromotions('42', storage), ['7', '9'])
  assert.deepEqual(loadDismissedPromotions('43', storage), [])
  storage.setItem('shoppinglive:dismissed-promotions:44', '{broken')
  assert.deepEqual(loadDismissedPromotions('44', storage), [])
  assert.doesNotThrow(() => saveDismissedPromotions('42', ['7'], { setItem: () => { throw new Error('quota') } }))
})
