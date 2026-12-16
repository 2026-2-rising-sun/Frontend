import { createHash } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import type { MockReply } from './mockServer.ts'

// 문구 A/B 배정(GET /catalog/v1/experiments/{experimentKey}/assignment). Backend CopyExperimentAssigner 와 같은 계산이다(ADR 0482).

const KEY = /^[a-z0-9][a-z0-9-]{0,63}$/
const VISITOR = /^[A-Za-z0-9-]{1,64}$/

/** SHA-256(`${experimentKey}:${personId}`) 앞 8바이트(부호 없는 빅엔디언)를 10000으로 나눈 나머지. 0~9999 */
export function copyBucket(experimentKey: string, personId: string): number {
  return Number(
    createHash('sha256')
      .update(`${experimentKey}:${personId}`, 'utf8')
      .digest()
      .readBigUInt64BE(0) % 10000n,
  )
}

/** 칸 번호가 A 비율(%) x 100 보다 작으면 A. 기본 50:50 */
export const copyGroup = (experimentKey: string, personId: string, aPercent = 50) =>
  copyBucket(experimentKey, personId) < aPercent * 100 ? 'A' : 'B'

/** 토큰이 JWT 면 sub(또는 memberId)를 회원 ID로 본다. 읽지 못하면 비회원으로 본다. */
const memberOf = (req: IncomingMessage) => {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
  try {
    const claims = JSON.parse(Buffer.from(token?.split('.')[1] ?? '', 'base64url').toString())
    const id = claims.sub ?? claims.memberId
    return id == null ? undefined : String(id)
  } catch {
    return undefined
  }
}

/** 로그인했으면 회원 ID, 아니면 visitorId 로 배정한다. 둘 다 없거나 형식이 틀리면 Prism 으로 넘긴다(계약의 400). */
export function experimentMock() {
  return (url: URL, req: IncomingMessage): MockReply | undefined => {
    const experimentKey =
      req.method === 'GET'
        ? /^\/v1\/experiments\/([^/]+)\/assignment$/.exec(url.pathname)?.[1]
        : undefined
    if (!experimentKey || !KEY.test(experimentKey)) return
    const visitorId = url.searchParams.get('visitorId') ?? ''
    const person = memberOf(req) ?? (VISITOR.test(visitorId) ? visitorId : undefined)
    if (person) return { body: { experimentKey, group: copyGroup(experimentKey, person) } }
  }
}
