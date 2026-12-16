import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { IncomingMessage } from 'node:http'
import { createHttpApi } from '../src/api/http'
import { createHttpClient } from '../src/api/http/client'
import { createExperiments } from '../src/api/http/experiments'
import type { CopyGroup, ExperimentsPort } from '../src/domain/experiments'
import {
  FREE_SHIPPING_EXPERIMENT,
  createAssignmentCache,
  freeShippingLabel,
} from '../src/features/shopping/copyExperiment'
import { copyBucket, copyGroup, experimentMock } from '../scripts/mockExperiments'

Object.assign(globalThis, { window: { location: { origin: 'http://localhost:5173' } } })
const envelope = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ success: true, data, error: null }), { status })

test('실험은 benefit-label-v1, 문구는 free-shipping 이고 A 는 무료배송, B 는 배송비 0원, 모르면 A 다', () => {
  assert.deepEqual(FREE_SHIPPING_EXPERIMENT, {
    experimentKey: 'benefit-label-v1',
    copyId: 'free-shipping',
  })
  assert.equal(freeShippingLabel('A'), '무료배송')
  assert.equal(freeShippingLabel('B'), '배송비 0원')
  assert.equal(freeShippingLabel(undefined), '무료배송')
})

test('비회원은 토큰 없이 visitorId 를 싣고 묻고, 응답의 group 을 그대로 쓴다', async () => {
  const calls: { url: URL; headers: Headers }[] = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: new URL(String(url)), headers: new Headers(init?.headers) })
    return envelope({ experimentKey: 'benefit-label-v1', group: 'B' })
  }
  assert.equal(
    await createHttpApi('/api').experiments.assignment('benefit-label-v1', 'visitor-1'),
    'B',
  )
  assert.equal(calls[0].url.pathname, '/api/catalog/v1/experiments/benefit-label-v1/assignment')
  assert.equal(calls[0].url.searchParams.get('visitorId'), 'visitor-1')
  assert.equal(calls[0].headers.has('Authorization'), false)
})

test('로그인했으면 토큰을 붙여 회원 ID 로 배정받는다', async () => {
  const headers: Headers[] = []
  globalThis.fetch = async (_url, init) => {
    headers.push(new Headers(init?.headers))
    return envelope({ experimentKey: 'benefit-label-v1', group: 'A' })
  }
  const request = createHttpClient('/api', {
    accessToken: () => 'member-token',
    unauthorized: () => {},
  })
  assert.equal(await createExperiments(request).assignment('benefit-label-v1', 'visitor-1'), 'A')
  assert.equal(headers[0].get('Authorization'), 'Bearer member-token')
})

test('A, B 가 아닌 그룹과 오류 응답은 실패로 본다', async () => {
  for (const response of [
    () => envelope({ experimentKey: 'benefit-label-v1', group: 'C' }),
    () => envelope(null),
    () => new Response('{}', { status: 500 }),
  ]) {
    globalThis.fetch = async () => response()
    await assert.rejects(
      createHttpApi('/api').experiments.assignment('benefit-label-v1', 'visitor-1'),
    )
  }
})

/** 부를 때마다 answers 에서 하나씩 꺼내 답하는 배정 포트 */
function port(...answers: (CopyGroup | Error)[]) {
  const calls: { experimentKey: string; visitorId: string }[] = []
  const experiments: ExperimentsPort = {
    async assignment(experimentKey, visitorId) {
      calls.push({ experimentKey, visitorId })
      const answer = answers.shift() ?? new Error('no answer')
      if (answer instanceof Error) throw answer
      return answer
    },
  }
  return { experiments, calls }
}

test('같은 사람은 한 번만 묻고, 동시에 여러 카드가 물어도 요청은 하나다', async () => {
  const { experiments, calls } = port('B')
  const cache = createAssignmentCache(experiments, 'benefit-label-v1')
  assert.equal(cache.peek('visitor'), undefined)
  const groups = await Promise.all([
    cache.get('visitor', () => 'v-1'),
    cache.get('visitor', () => 'v-1'),
    cache.get('visitor', () => 'v-1'),
  ])
  assert.deepEqual(groups, ['B', 'B', 'B'])
  assert.equal(await cache.get('visitor', () => 'v-1'), 'B')
  assert.equal(cache.peek('visitor'), 'B')
  assert.deepEqual(calls, [{ experimentKey: 'benefit-label-v1', visitorId: 'v-1' }])
})

test('로그인 상태가 바뀌어 사람이 바뀌면 다시 묻고, 돌아오면 기억한 값을 쓴다', async () => {
  const { experiments, calls } = port('A', 'B')
  const cache = createAssignmentCache(experiments, 'benefit-label-v1')
  assert.equal(await cache.get('visitor', () => 'v-1'), 'A')
  assert.equal(await cache.get('member:7', () => 'v-1'), 'B')
  assert.equal(await cache.get('visitor', () => 'v-1'), 'A')
  assert.equal(calls.length, 2)
})

test('배정을 받지 못하면 모름(undefined)으로 남고 같은 사람으로는 다시 묻지 않는다', async () => {
  const { experiments, calls } = port(new Error('500'), 'B')
  const cache = createAssignmentCache(experiments, 'benefit-label-v1')
  assert.equal(await cache.get('visitor', () => 'v-1'), undefined)
  assert.equal(await cache.get('visitor', () => 'v-1'), undefined)
  assert.equal(freeShippingLabel(cache.peek('visitor')), '무료배송')
  assert.equal(calls.length, 1)
})

test('방문자 ID 를 읽다 실패해도 예외 없이 모름이 된다', async () => {
  const { experiments, calls } = port('B')
  const cache = createAssignmentCache(experiments, 'benefit-label-v1')
  assert.equal(
    await cache.get('visitor', () => {
      throw new Error('storage')
    }),
    undefined,
  )
  assert.equal(calls.length, 0)
})

test('모의 서버는 Backend 와 같은 칸 번호를 낸다(SHA-256 앞 8바이트 mod 10000)', () => {
  // Backend CopyExperimentAssignerTest 의 기대값
  assert.equal(copyBucket('benefit-label-v1', 'visitor-1'), 9595)
  assert.equal(copyBucket('benefit-label-v1', '00000000-0000-4000-8000-000000000001'), 13)
  assert.equal(copyBucket('benefit-label-v2', 'visitor-1'), 2610)
  assert.equal(copyGroup('benefit-label-v1', 'visitor-1'), 'B')
  assert.equal(copyGroup('benefit-label-v1', '00000000-0000-4000-8000-000000000001'), 'A')
})

test('모의 서버는 로그인했으면 회원 ID(토큰 sub), 아니면 visitorId 로 배정한다', () => {
  const handle = experimentMock()
  const req = (authorization?: string) =>
    ({ method: 'GET', headers: authorization ? { authorization } : {} }) as IncomingMessage
  const url = (query: string) =>
    new URL(`http://127.0.0.1/v1/experiments/benefit-label-v1/assignment${query}`)
  assert.deepEqual(handle(url('?visitorId=visitor-1'), req())?.body, {
    experimentKey: 'benefit-label-v1',
    group: 'B',
  })
  const token = `x.${Buffer.from(JSON.stringify({ sub: '00000000-0000-4000-8000-000000000001' })).toString('base64url')}.y`
  assert.deepEqual(handle(url('?visitorId=visitor-1'), req(`Bearer ${token}`))?.body, {
    experimentKey: 'benefit-label-v1',
    group: 'A',
  })
  // 사람을 알 수 없거나 키 형식이 틀리면 Prism(계약의 400)으로 넘긴다.
  assert.equal(handle(url(''), req()), undefined)
  assert.equal(
    handle(new URL('http://127.0.0.1/v1/experiments/Bad_Key/assignment?visitorId=v'), req()),
    undefined,
  )
})
