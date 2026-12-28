import { randomUUID } from 'node:crypto'
import type { APIRequestContext, Page, TestInfo } from '@playwright/test'
import { expect, test as base } from '../shopping/fixture'

export { expect }

export interface ApiFailure { method: string; path: string; status: number | string }
export interface AllowedFailure { method: string; path: RegExp; status: number }

// 실서버 E2E 공통: 시나리오 동안 실패한 /api 호출(응답 4xx·5xx, 전송 실패)을 모아 0건이어야 통과한다.
// 일부러 실패시키는 호출은 테스트가 `apiFailures.allow(...)`로 한 건씩 미리 허용한다(메서드·경로·상태가 모두 맞는 첫 한 건만 면제).
export const test = base.extend<{ apiFailures: { allow(failure: AllowedFailure): void; watch(page: Page): void } }>({
  apiFailures: [async ({ page }, use) => {
    const failures: ApiFailure[] = []
    const allowedFailures: AllowedFailure[] = []
    // 테스트가 직접 만든 다른 페이지(예: 구매자 브라우저)도 watch 로 같은 목록에 모은다.
    const watch = (target: Page) => {
      target.on('response', response => {
        const { pathname } = new URL(response.url())
        if (!pathname.startsWith('/api/') || response.status() < 400) return
        const method = response.request().method()
        const index = allowedFailures.findIndex(a => a.method === method && a.path.test(pathname) && a.status === response.status())
        if (index >= 0) { allowedFailures.splice(index, 1); return }
        failures.push({ method, path: pathname, status: response.status() })
      })
      target.on('requestfailed', request => {
        const { pathname } = new URL(request.url())
        const error = request.failure()?.errorText ?? ''
        // 화면 이동 중 취소된 요청은 실패가 아니다.
        if (pathname.startsWith('/api/') && !/ERR_ABORTED/.test(error)) failures.push({ method: request.method(), path: pathname, status: error })
      })
    }
    watch(page)
    await use({ allow: failure => { allowedFailures.push(failure) }, watch })
    expect(failures, '실패한 /api 호출').toEqual([])
    expect(allowedFailures, '허용했지만 일어나지 않은 실패 호출').toEqual([])
  }, { auto: true }],
})

/** 단계별 스크린샷. 통과해도 test-results/payment/ 아래에 남는다. */
export async function shot(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true })
}

export async function bearer(request: APIRequestContext, email: string, password: string) {
  const response = await request.post('/api/member/v1/auth/login', { data: { email, password } })
  expect(response.ok(), `로그인 ${email}`).toBe(true)
  return { Authorization: `Bearer ${(await response.json()).data.accessToken}` }
}

/** 판매자가 옵션(SKU) 하나에 고정 할인 쿠폰을 만들고 구매자가 받는다. 신청은 접수만 되고 발급은 뒤에서 하므로 내 쿠폰에 보일 때까지 기다린다. */
export async function claimCoupon(request: APIRequestContext, seller: Record<string, string>, buyer: Record<string, string>, skuId: number, discount: number) {
  const now = Date.now()
  const created = await request.post('/api/commercecore/v1/seller/coupons', {
    headers: seller,
    data: {
      name: `e2e-141-${randomUUID().slice(0, 8)}`, fixedDiscount: discount, issuanceLimit: 1,
      startsAt: new Date(now - 60000).toISOString(), endsAt: new Date(now + 3600000).toISOString(), expiresAt: new Date(now + 7200000).toISOString(),
      skuIds: [skuId],
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const id = (await created.json()).data.id as string
  const claim = await request.post(`/api/commercecore/v1/coupons/${id}/claims`, { headers: buyer })
  expect(claim.ok(), await claim.text()).toBe(true)
  await expect.poll(async () => {
    const mine = await request.get('/api/commercecore/v1/me/coupons?page=0&size=20', { headers: buyer })
    return mine.ok() && ((await mine.json()).data as { couponId: string }[]).some(c => c.couponId === id)
  }, { message: `쿠폰 ${id} 신청(응답 ${claim.status()}) 뒤 30초 안에 내 쿠폰에 발급되지 않았어요`, timeout: 30000, intervals: [500, 1000, 2000] }).toBe(true)
  return id
}

/** 서버가 값을 바꾸는 중일 수 있어, 같은 값이 연달아 두 번 나올 때까지(interval 간격으로) 기다려 그 값을 돌려준다. */
export async function settled<T>(read: () => Promise<T>, { timeout = 60000, interval = 3000 } = {}): Promise<T> {
  const deadline = Date.now() + timeout
  let previous = JSON.stringify(await read())
  for (;;) {
    await new Promise(resolve => setTimeout(resolve, interval))
    const value = await read()
    if (JSON.stringify(value) === previous) return value
    if (Date.now() > deadline) throw new Error('값이 안정되지 않았어요: ' + previous)
    previous = JSON.stringify(value)
  }
}
