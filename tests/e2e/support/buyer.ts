import { randomUUID } from 'node:crypto'
import { expect, type APIRequestContext } from '@playwright/test'

// 구매자당 진행 중 주문은 1건이라 테스트마다 새 로컬 회원을 만든다. 실제 Member 가입 API를 쓴다.
export async function signUpBuyer(request: APIRequestContext) {
  const email = `e2e-${randomUUID()}@local.test`
  const password = randomUUID()
  const response = await request.post('/api/member/v1/auth/signup', {
    data: { email, password, displayName: 'e2e 구매자' },
  })
  expect(response.status(), '구매자 회원가입').toBeLessThan(300)
  return { email, password }
}
