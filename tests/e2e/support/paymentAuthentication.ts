import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'

// 브라우저 인증만 대역으로 제공한다. Core→Payment→로컬 PG 결과는 실제 스택이 처리한다.
export async function installAuthenticationDouble(page: Page) {
  await page.route('http://127.0.0.1:57040/fixture/authentications', route => {
    const { pgOrderId, amount } = route.request().postDataJSON()
    return route.fulfill({ json: { label: 'PG_AUTH_DOUBLE', outcome: 'authenticated', paymentKey: 'shopping-' + randomUUID(), orderId: pgOrderId, amount } })
  })
}
