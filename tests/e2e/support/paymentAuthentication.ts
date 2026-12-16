import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'

export type AuthenticationOutcome = 'authenticated' | 'cancelled' | 'failed'

// 브라우저 인증만 대역으로 제공한다. Core→Payment→로컬 PG 결과는 실제 스택이 처리한다.
// 가짜 토스는 paymentKey 접두사(`pk-decline` 등)로 승인 시나리오를 고른다.
export async function installAuthenticationDouble(
  page: Page,
  { paymentKeyPrefix = 'shopping', outcome = 'authenticated' as AuthenticationOutcome } = {},
) {
  await page.route('http://127.0.0.1:57040/fixture/authentications', (route) => {
    const { pgOrderId, amount } = route.request().postDataJSON()
    return route.fulfill({
      json: {
        label: 'PG_AUTH_DOUBLE',
        outcome,
        paymentKey: `${paymentKeyPrefix}-${randomUUID()}`,
        orderId: pgOrderId,
        amount,
      },
    })
  })
}
