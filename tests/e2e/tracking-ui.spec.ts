import { test, expect, type Page } from '@playwright/test'

const envelope = (data: unknown) => ({ success: true, data, error: null })
const product = { productId: 7, name: '수분 크림', mainImageUrl: null, price: 12000, salesStatus: 'ON_SALE', available: 5, purchasable: true }

/** 화면을 숨긴 것처럼 만들어 남은 기록을 바로 보내게 한다. */
const hide = (page: Page) => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
})

test('화면 진입, 상품 상세, 바로 구매가 기록 요청으로 나간다', async ({ page }) => {
  const events: Record<string, unknown>[] = []
  await page.route(/\/api\/(member|commercecore|catalog|live|notification)\//, async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/catalog/v1/behavior-events')) {
      events.push(...route.request().postDataJSON().events)
      return route.fulfill({ status: 202, json: { accepted: 0, rejected: 0 } })
    }
    if (url.pathname.endsWith('/catalog/v1/products/7')) return route.fulfill({ json: envelope(product) })
    return route.fulfill({ status: 401 })
  })

  await page.goto('/products/7')
  await expect(page.getByRole('heading', { name: '수분 크림' })).toBeVisible()
  await page.getByRole('link', { name: '바로 구매' }).click()
  await expect(page).toHaveURL(/\/login/)
  await hide(page)

  await expect.poll(() => events.map(e => e.eventType)).toEqual(expect.arrayContaining(['PAGE_VIEW', 'PRODUCT_DETAIL_VIEW', 'PURCHASE_CLICK']))
  const detail = events.find(e => e.eventType === 'PRODUCT_DETAIL_VIEW')
  expect(detail).toMatchObject({ screen: 'PRODUCT_DETAIL', productId: 7, entry: 'DIRECT' })
  expect(events.filter(e => e.eventType === 'PRODUCT_DETAIL_VIEW')).toHaveLength(1)
  expect(events.find(e => e.eventType === 'PURCHASE_CLICK')).toMatchObject({ productId: 7, action: 'BUY_NOW', quantity: 1 })
  expect(events.filter(e => e.eventType === 'PAGE_VIEW').map(e => e.screen)).toEqual(['PRODUCT_DETAIL', 'CHECKOUT', 'OTHER'])
  // 비회원은 주문서에 잠깐 들어갔다가 로그인으로 넘어간다. 직전 화면이 이어지는지 본다.
  expect(events.filter(e => e.eventType === 'PAGE_VIEW').map(e => e.referrerScreen)).toEqual([undefined, 'PRODUCT_DETAIL', 'CHECKOUT'])
  expect(new Set(events.map(e => e.visitorId)).size).toBe(1)
  expect(JSON.stringify(events)).not.toContain('localhost')
})
