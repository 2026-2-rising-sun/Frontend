import { randomUUID } from 'node:crypto'
import { formatPrice, kstToday, shiftDate } from '../../../src/lib/format'
import { signUpBuyer } from '../support/buyer'
import { installAuthenticationDouble } from '../support/paymentAuthentication'
import { bearer, expect, settled, shot, test } from '../support/realServer'
import { login } from '../shopping/fixture'

// #141 판매자 센터: 상품 등록(브랜드명 자동)과 결제·환불이 매출 분석(ClickHouse)에 반영되는지 실서버로 확인한다.
// ClickHouse 적재는 Kafka 이벤트 뒤 10~15초 늦으므로 이 스펙에서만 폴링으로 기다린다. 금액은 시나리오 전후 차이로 단정한다.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1cAAAAASUVORK5CYII=', 'base64')
const core = '/api/commercecore/v1'
const SELLER = { email: 'seller@local.test', password: 'seller', brand: '소담결' }
const PRICE = 7000
const metrics = '/api/analytics/v1/seller'

interface Summary { orderCount: number; quantity: number; salesAmount: number; refundAmount: number; netSalesAmount: number }

test('판매자 센터: 등록한 상품의 결제·환불이 매출 분석에 반영된다', async ({ page, browser, request, apiFailures }, info) => {
  test.setTimeout(300000)
  const seller = await bearer(request, SELLER.email, SELLER.password)
  // KST 날짜 기준 이틀(자정 전후에도 UTC·KST 어느 쪽 집계 날짜든 포함)
  const range = `from=${shiftDate(kstToday(), -1)}&to=${kstToday()}`
  const summary = async () => (await (await request.get(`${metrics}/sales-summary?${range}`, { headers: seller })).json()).data as Summary
  const ranking = async (productId: number) => ((await (await request.get(`${metrics}/sku-rankings?${range}`, { headers: seller })).json()).data as { productId: number; productName: string; quantity: number; salesAmount: number; refundAmount: number }[]).find(row => row.productId === productId)
  // 앞선 작업의 적재가 끝나 값이 멈춘 뒤를 기준으로 삼는다. ClickHouse 적재가 10~15초 늦으므로 15초 간격으로 두 번 같아야 한다.
  const before = await settled(summary, { timeout: 120000, interval: 15000 })

  // 1) 판매자 로그인 → 상품 등록. 브랜드명은 판매자 이름이 자동으로 들어간다.
  await login(page, SELLER.email, SELLER.password)
  await expect(page.getByRole('heading', { name: '상품 관리', exact: true })).toBeVisible()
  await page.goto('/seller/products/new')
  const name = `e2e-141 매출 ${randomUUID().slice(0, 8)}`
  await page.getByLabel('상품명', { exact: true }).fill(name)
  await page.getByLabel('카테고리', { exact: true }).selectOption({ label: '뷰티' })
  await page.getByLabel('상품 설명', { exact: true }).fill('매출 분석 실서버 E2E 상품')
  await page.getByLabel('대표 이미지', { exact: true }).setInputFiles({ name: 'product.png', mimeType: 'image/png', buffer: png })
  await page.getByLabel('판매 가격 1(원)', { exact: true }).fill(String(PRICE))
  await page.getByLabel('초기 재고 1(개)', { exact: true }).fill('20')
  const created = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/seller/products/registrations'))
  await page.getByRole('button', { name: '상품 등록', exact: true }).click()
  const response = await created
  expect(response.status(), await response.text()).toBe(201)
  await expect(page.getByRole('heading', { name: '상품 등록 완료', exact: true })).toBeVisible()
  const productId = Number((await response.json()).data.productId)
  await shot(page, info, 'seller-registered')
  // 화면은 브랜드명을 입력받지 않는다. 등록 요청이 판매자 이름을 채워 보내 Catalog 의 brandName 이 판매자 이름이 된다.
  await expect.poll(async () => (await (await request.get(`/api/catalog/v1/products/${productId}`)).json()).data?.brandName, { timeout: 60000 }).toBe(SELLER.brand)

  // 2) 새 구매자가 2개를 사고(가짜 토스, 승인키 pk-ok-*) 1개를 환불한다
  const buyer = await signUpBuyer(request)
  const buyerHeaders = await bearer(request, buyer.email, buyer.password)
  const buyerPage = await (await browser.newContext({ baseURL: info.project.use.baseURL })).newPage()
  apiFailures.watch(buyerPage)
  await installAuthenticationDouble(buyerPage, { paymentKeyPrefix: 'pk-ok' })
  await login(buyerPage, buyer.email, buyer.password)
  await expect(buyerPage.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
  await buyerPage.goto(`/products/${productId}`)
  await expect(buyerPage.getByRole('link', { name: SELLER.brand, exact: true })).toBeVisible()
  await buyerPage.getByRole('button', { name: '수량 늘리기' }).click()
  await buyerPage.getByRole('link', { name: '바로 구매' }).click()
  await expect(buyerPage).toHaveURL(/\/order-sheets\/[^/?]+$/)
  const number = new URL(buyerPage.url()).pathname.split('/').pop()!
  await buyerPage.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  const pay = 2 * PRICE + 3000
  await buyerPage.getByRole('button', { name: `${formatPrice(pay)} 결제하기`, exact: true }).click()
  await expect(buyerPage.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
  const order = (await (await request.get(`${core}/orders/${number}`, { headers: buyerHeaders })).json()).data
  expect(order).toMatchObject({ status: 'PAID', totalAmount: 2 * PRICE, shippingFee: 3000, paymentAmount: pay })
  await buyerPage.context().close()

  // 3) 결제가 매출에 반영된다: 주문 +1, 수량 +2, 매출 +상품 금액(배송비 제외)
  await expect.poll(async () => { const now = await summary(); return [now.orderCount - before.orderCount, now.quantity - before.quantity, now.salesAmount - before.salesAmount] }, { timeout: 90000, intervals: [2000, 3000, 5000] })
    .toEqual([1, 2, 2 * PRICE])
  await expect.poll(() => ranking(productId), { timeout: 30000 }).toMatchObject({ productName: name, quantity: 2, salesAmount: 2 * PRICE, refundAmount: 0 })

  // 4) 1개 환불(배송비 없음) → 환불 +7,000, 순매출 +7,000
  const refund = await request.post(`${core}/orders/${number}/refunds`, { headers: { ...buyerHeaders, 'X-Idempotency-Key': randomUUID() }, data: { items: [{ orderItemId: order.items[0].orderItemId, quantity: 1 }] } })
  expect(refund.status(), await refund.text()).toBeLessThan(300)
  await expect.poll(async () => { const now = await summary(); return [now.refundAmount - before.refundAmount, now.netSalesAmount - before.netSalesAmount] }, { timeout: 90000, intervals: [2000, 3000, 5000] })
    .toEqual([PRICE, 2 * PRICE - PRICE])
  await expect.poll(() => ranking(productId), { timeout: 30000 }).toMatchObject({ quantity: 2, salesAmount: 2 * PRICE, refundAmount: PRICE })

  // 5) 매출 분석 화면이 같은 값을 보인다
  await page.goto('/seller/analytics')
  await expect(page.getByRole('heading', { name: '매출 분석', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '7일', exact: true }).click()
  const row = page.getByRole('row').filter({ hasText: name })
  await expect(row).toBeVisible()
  await expect(row).toContainText('2개')
  await expect(row).toContainText(formatPrice(2 * PRICE))
  await expect(row).toContainText(formatPrice(PRICE))
  // 화면의 7일 요약은 같은 기간의 서버 값과 같다
  const week = (await (await request.get(`${metrics}/sales-summary?from=${shiftDate(kstToday(), -6)}&to=${kstToday()}`, { headers: seller })).json()).data as Summary
  const tile = (label: string) => page.locator('dt').filter({ hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]')
  await expect(tile('순매출')).toHaveText(formatPrice(week.netSalesAmount))
  await expect(tile('매출')).toHaveText(formatPrice(week.salesAmount))
  await expect(tile('환불')).toHaveText(formatPrice(week.refundAmount))
  await expect(tile('주문')).toHaveText(`${week.orderCount.toLocaleString()}건`)
  await shot(page, info, 'seller-analytics')
})
