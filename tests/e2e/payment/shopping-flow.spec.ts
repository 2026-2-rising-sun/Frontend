import type { APIRequestContext, Page } from '@playwright/test'
import { formatPrice } from '../../../src/lib/format'
import { signUpBuyer } from '../support/buyer'
import { installAuthenticationDouble } from '../support/paymentAuthentication'
import { bearer, claimCoupon, expect, settled, shot, test } from '../support/realServer'
import { login } from '../shopping/fixture'

// #141 쇼핑·결제·환불을 샘플 데이터(Infra local/sample)가 들어간 실서버로 끝까지 확인한다. /api 는 가로채지 않는다.
// 준비: tests/README.md "실서버 통합 E2E". 금액은 서버 응답과 맞추고, 샘플 주문과 섞이지 않도록 이 시나리오의 전후 값으로 단정한다.
const catalog = '/api/catalog/v1'
const core = '/api/commercecore/v1'
const SHIPPING = 3000

// 샘플 상품(Infra local/sample/products.md). 판매자 A = 소담결, B = 블러썸노트.
const A = { productId: 100001, name: '시카 수분 크림', brand: '소담결', size: '50ml', unit: 21000, original: 26000, sellerLogin: ['seller@local.test', 'seller'] }
const B = { productId: 100007, name: '앰버 핸드 & 바디 워시', brand: '블러썸노트', size: '300ml', skuId: 100014, unit: 15800, sellerLogin: ['seller2@local.test', 'seller2'] }
const B_COUPON = 2000

async function products(request: APIRequestContext, query: string) {
  const response = await request.get(`${catalog}/products?${query}`)
  expect(response.ok(), await response.text()).toBe(true)
  return (await response.json()).data.items as { productId: number; name: string; price: number; brandName: string; category: string; originalPrice: number | null; deliveryType: string | null }[]
}
async function signIn(page: Page, who: { email: string; password: string }) {
  await login(page, who.email, who.password)
  await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
}
async function orderOf(request: APIRequestContext, buyer: { headers: Record<string, string>; number: string }) {
  const response = await request.get(`${core}/orders/${buyer.number}`, { headers: buyer.headers })
  expect(response.ok(), await response.text()).toBe(true)
  return (await response.json()).data
}
const cardLinks = (page: Page) => page.locator('main a[href^="/products/"]')
async function expectOrder(page: Page, names: string[]) {
  await expect(cardLinks(page).first()).toBeVisible()
  for (const [index, name] of names.entries()) await expect(cardLinks(page).nth(index)).toContainText(name)
}

test('홈: 배너·요즘 주목 상품·이 상품 어때요·브랜드 TOP10·인기템', async ({ page, request }, info) => {
  await page.goto('/')
  // 배너: HOME_HERO 3장 중 방송(/today)은 꺼져 있어 2장(세일·랭킹)
  const banner = page.getByRole('region', { name: '메인 배너' })
  await expect(banner).toBeVisible()
  await expect(banner.locator('[aria-roledescription=slide]')).toHaveCount(2)
  await page.getByRole('button', { name: '자동 넘김 멈춤' }).click()

  // 요즘 주목 받는 상품 = 랭킹 상위 4개, 더보기 창, 다른 상품 보기
  const ranking = await products(request, 'status=ON_SALE&sort=RANKING&size=12')
  const trending = page.getByRole('region', { name: '요즘 주목 받는 상품' })
  for (const [index, product] of ranking.slice(0, 4).entries()) await expect(trending.getByRole('link').nth(index)).toContainText(product.name)
  await trending.getByRole('button', { name: /다른 상품 보기/ }).click()
  await expect(trending.getByRole('link').first()).toContainText(ranking[4].name)
  await trending.getByRole('button', { name: /더보기/ }).click()
  const dialog = page.getByRole('dialog', { name: '요즘 주목 받는 상품' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('link').first()).toContainText(ranking[0].name)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  // 이 상품 어때요? = 최신순 5개
  const latest = await products(request, 'status=ON_SALE&sort=LATEST&size=5')
  const latestSection = page.getByRole('region', { name: '이 상품 어때요?' })
  await expect(latestSection.getByRole('link')).toHaveCount(5)
  for (const [index, product] of latest.entries()) await expect(latestSection.getByRole('link').nth(index)).toContainText(product.name)

  // 인기템 상위 10개와 순위 화면 링크
  const hot = page.getByRole('region', { name: '인기템' })
  await expect(hot.getByRole('link', { name: /원/ })).toHaveCount(10)
  await expect(hot.getByRole('link', { name: '더보기' })).toHaveAttribute('href', '/ranking')
  await shot(page, info, 'home')

  // 브랜드 TOP10 클릭 → 그 브랜드 상품만
  const brands = page.getByRole('region', { name: '주목해야 할 브랜드 TOP 10' })
  await expect(brands.getByRole('button')).toHaveCount(10)
  await brands.getByRole('button', { name: /블러썸노트$/ }).click()
  await expect(page).toHaveURL(/\/categories\/beauty\?brand=/)
  const mine = await products(request, 'category=BEAUTY&brand=' + encodeURIComponent('블러썸노트') + '&size=50')
  expect(mine.length).toBeGreaterThan(0)
  await expect(cardLinks(page)).toHaveCount(mine.length)
  await expect(page.getByRole('button', { name: '블러썸노트', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await shot(page, info, 'home-brand')
})

test('홈 배너: 기획전 배너에 실제 상품 카드가 보이고 누르면 상세로 간다', async ({ page, request }) => {
  await page.goto('/')
  const banner = page.getByRole('region', { name: '메인 배너' })
  await page.getByRole('button', { name: '자동 넘김 멈춤' }).click()
  // 상품을 못 찾은 배너(예: 쿠폰 할인 상품이 없는 세일 배너)는 도형 그래픽이라, 상품 카드가 있는 배너가 나올 때까지 넘긴다.
  const card = banner.locator('a[href^="/products/"]:visible').first()
  for (let i = 0; i < 2 && !(await card.isVisible()); i++) {
    await page.waitForTimeout(1500)
    if (!(await card.isVisible())) await banner.getByRole('button', { name: '다음 배너' }).click()
  }
  await expect(card).toBeVisible()
  const href = (await card.getAttribute('href'))!
  const id = href.split('/').pop()!
  const product = (await (await request.get(`${catalog}/products/${id}`)).json()).data
  // 카드는 서버의 실제 상품(이름·판매가)을 보여 준다
  await expect(card).toContainText(product.name)
  await expect(card).toContainText(formatPrice(product.price))
  await card.click()
  await expect(page).toHaveURL(new RegExp(`/products/${id}$`))
  await expect(page.getByRole('heading', { name: product.name, level: 1 })).toBeVisible()
})

test('검색: 최근·급상승 검색어 펼침, 검색 실행, 최근 검색어 삭제', async ({ page, request }, info) => {
  await page.goto('/')
  const box = page.getByRole('search').first().getByRole('searchbox', { name: '상품 검색' })
  await box.click()
  const popover = page.getByRole('region', { name: '검색어 추천' })
  await expect(popover.getByRole('heading', { name: '최근 검색어' })).toBeVisible()
  await expect(popover.getByText('최근 검색어가 없어요.')).toBeVisible()
  await expect(popover.getByRole('heading', { name: '급상승 검색어' })).toBeVisible()
  await expect(popover.getByRole('listitem').filter({ hasText: '수분 크림' })).toBeVisible()

  await box.fill('수분')
  await box.press('Enter')
  await expect(page).toHaveURL(/\/\?q=%EC%88%98%EB%B6%84/)
  await expect(page.getByRole('heading', { name: "'수분' 검색 결과" })).toBeVisible()
  const found = await products(request, 'q=' + encodeURIComponent('수분') + '&sort=LATEST&size=12')
  expect(found.length).toBeGreaterThan(0)
  await expect(cardLinks(page)).toHaveCount(found.length)
  await shot(page, info, 'search')

  await box.click()
  const recent = page.getByRole('region', { name: '검색어 추천' }).getByRole('listitem').filter({ hasText: '수분' }).first()
  await expect(recent).toBeVisible()
  await page.getByRole('button', { name: '수분 삭제' }).click()
  await expect(page.getByText('최근 검색어가 없어요.')).toBeVisible()
  // 새로고침해도 삭제 상태가 유지된다
  await page.reload()
  await page.getByRole('searchbox', { name: '상품 검색' }).first().click()
  await expect(page.getByText('최근 검색어가 없어요.')).toBeVisible()
})

test('카테고리: 브랜드·세일·오늘출발·가격·재검색 필터와 조합, 정렬 4종', async ({ page, request }, info) => {
  await page.goto('/categories/living')
  const living = await products(request, 'category=LIVING&sort=RANKING&size=50')
  expect(living.length).toBeGreaterThan(4)
  await expect(page.getByRole('heading', { name: '생활' })).toBeVisible()
  await expectOrder(page, living.map(p => p.name))
  const filter = page.getByRole('group', { name: '상품 필터' })

  // 정렬 4종은 서버 정렬과 같은 순서로 보인다
  for (const [label, sort] of [['신상품순', 'LATEST'], ['낮은 가격순', 'PRICE_ASC'], ['높은 가격순', 'PRICE_DESC'], ['랭킹순', 'RANKING']] as const) {
    await page.getByRole('button', { name: /^정렬:/ }).click()
    await page.getByRole('radio', { name: new RegExp(label) }).click()
    await expect(page.getByRole('button', { name: `정렬: ${label}` })).toBeVisible()
    const expected = await products(request, `category=LIVING&sort=${sort}&size=50`)
    await expectOrder(page, expected.map(p => p.name))
  }

  // 브랜드 → 세일 → 오늘출발 → 가격 → 결과 내 재검색 순으로 겹쳐 건다
  await filter.getByRole('button', { name: '모노하우스', exact: true }).click()
  let expected = (await products(request, 'category=LIVING&brand=' + encodeURIComponent('모노하우스') + '&size=50')).map(p => p.name)
  await expect(cardLinks(page)).toHaveCount(expected.length)
  await filter.getByRole('button', { name: '세일', exact: true }).click()
  expected = (await products(request, 'category=LIVING&brand=' + encodeURIComponent('모노하우스') + '&onSale=true&size=50')).map(p => p.name)
  expect(expected.length).toBeGreaterThan(0)
  await expect(cardLinks(page)).toHaveCount(expected.length)
  await filter.getByRole('button', { name: '오늘출발', exact: true }).click()
  expected = (await products(request, 'category=LIVING&brand=' + encodeURIComponent('모노하우스') + '&onSale=true&deliveryType=TODAY&size=50')).map(p => p.name)
  expect(expected).toEqual(['뚜껑형 라탄 빨래 바구니'])
  await expect(cardLinks(page)).toHaveCount(1)
  await expect(cardLinks(page).first()).toContainText('뚜껑형 라탄 빨래 바구니')
  // 카드 태그: 할인율·세일·오늘출발
  await expect(cardLinks(page).first()).toContainText('세일')
  await expect(cardLinks(page).first()).toContainText('오늘출발')
  await expect(cardLinks(page).first().locator('del')).toHaveText(formatPrice(36000))
  await filter.getByRole('button', { name: '2만원 ~ 3만원', exact: true }).click()
  await expect(cardLinks(page)).toHaveCount(1)
  await filter.getByRole('button', { name: '3만원 ~ 4만원', exact: true }).click()
  await expect(page.getByText('조건에 맞는 상품이 없어요')).toBeVisible()
  await shot(page, info, 'category-empty')

  // 초기화 뒤 가격 직접 입력 + 재검색
  await filter.getByRole('button', { name: '초기화' }).click()
  await expect(cardLinks(page)).toHaveCount(living.length)
  await filter.getByLabel('최소 가격(원)').fill('15000')
  await filter.getByLabel('최대 가격(원)').fill('20000')
  await filter.getByRole('button', { name: '적용' }).click()
  expected = (await products(request, 'category=LIVING&minPrice=15000&maxPrice=20000&size=50')).map(p => p.name)
  await expect(cardLinks(page)).toHaveCount(expected.length)
  await filter.getByLabel('결과 내 재검색').fill('도마')
  await filter.getByRole('button', { name: '검색', exact: true }).click()
  expected = (await products(request, 'category=LIVING&minPrice=15000&maxPrice=20000&q=' + encodeURIComponent('도마') + '&size=50')).map(p => p.name)
  expect(expected.length).toBeGreaterThan(0)
  await expect(cardLinks(page)).toHaveCount(expected.length)
  await shot(page, info, 'category-filters')
})

// ── 여기부터 한 구매자의 연속 시나리오: 담기 → 장바구니 → 결제 → 환불 → 마이페이지 ─────────────────────────
test.describe.serial('구매자 시나리오', () => {
  const buyer = {} as { email: string; password: string; headers: Record<string, string>; couponId: string; number: string }
  // 시나리오 전 값. 샘플 주문과 섞이지 않도록 이 구매자(새 회원)의 값만 쓴다.
  const expected = { product: 2 * A.unit + B.unit, shipping: 2 * SHIPPING, discount: B_COUPON, pay: 2 * A.unit + B.unit - B_COUPON + 2 * SHIPPING }

  test.beforeAll(async ({ request }) => {
    Object.assign(buyer, await signUpBuyer(request))
    buyer.headers = await bearer(request, buyer.email, buyer.password)
    // 브랜드명 = 판매자명: 판매자 계정의 이름이 상품의 brandName 과 같다.
    for (const seller of [A, B]) {
      const headers = await bearer(request, seller.sellerLogin[0], seller.sellerLogin[1])
      const me = await (await request.get('/api/member/v1/members/me', { headers })).json()
      expect(me.data.displayName).toBe(seller.brand)
    }
    buyer.couponId = await claimCoupon(request, await bearer(request, ...(B.sellerLogin as [string, string])), buyer.headers, B.skuId, B_COUPON)
  })

  test('상세: 브랜드·별점·배송 안내, 옵션 선택, 장바구니 담기', async ({ page, request }, info) => {
    await signIn(page, buyer)
    await page.goto(`/products/${A.productId}`)
    await expect(page.getByRole('heading', { name: A.name, level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: A.brand, exact: true })).toHaveAttribute('href', `/categories/beauty?brand=${encodeURIComponent(A.brand)}`)
    await expect(page.getByRole('navigation', { name: '현재 위치' })).toContainText('뷰티')
    await expect(page.getByText(/^리뷰 [\d,]+건$/)).toBeVisible()
    await expect(page.getByText('배송비 3,000원 · 같은 브랜드 상품끼리 묶음배송')).toBeVisible()
    await expect(page.getByLabel(`할인 전 ${formatPrice(A.original)}`)).toBeVisible()
    // 정가 아래에 할인율과 판매가, 혜택 태그 칩
    await expect(page.getByText(new RegExp(`^${Math.round((1 - A.unit / A.original) * 100)}%\\s?할인\\s?${formatPrice(A.unit)}$`))).toBeVisible()
    await expect(page.getByText('세일', { exact: true })).toBeVisible()
    // 옵션을 고르기 전에는 담을 수 없고, 고르면 그 SKU 금액으로 바뀐다
    await expect(page.getByRole('button', { name: '장바구니 담기' })).toBeDisabled()
    await expect(page.getByText('옵션을 선택해 주세요')).toBeVisible()
    await page.getByRole('combobox', { name: '사이즈' }).selectOption({ label: A.size })
    await page.getByRole('button', { name: '수량 늘리기' }).click()
    await expect(page.getByText('총 상품 금액').locator('..')).toContainText(formatPrice(2 * A.unit))
    await shot(page, info, 'detail')
    await page.getByRole('button', { name: '장바구니 담기' }).click()
    await expect(page.getByText('장바구니에 담았어요.')).toBeVisible()
    await expect(page.getByRole('group', { name: '장바구니에 담은 수량' })).toBeVisible()

    await page.goto(`/products/${B.productId}`)
    await page.getByRole('combobox', { name: /옵션|사이즈/ }).selectOption({ label: B.size })
    await page.getByRole('button', { name: '장바구니 담기' }).click()
    await expect(page.getByText('장바구니에 담았어요.')).toBeVisible()
    const cart = await (await request.get(`${core}/cart/items`, { headers: buyer.headers })).json()
    expect((cart.data ?? cart).items.map((i: { quantity: number }) => i.quantity).sort()).toEqual([1, 2])
  })
  test('장바구니: 판매자 묶음·묶음 선택·정가 취소선·상품 링크·배송비 합계', async ({ page }, info) => {
    await signIn(page, buyer)
    await page.goto('/cart')
    const bundleA = page.getByRole('region', { name: `${A.brand} 묶음` })
    const bundleB = page.getByRole('region', { name: `${B.brand} 묶음` })
    await expect(bundleA).toBeVisible()
    await expect(bundleB).toBeVisible()
    // 정가 취소선(정가 × 수량)과 상품 링크
    const rowA = bundleA.getByRole('region', { name: A.name })
    await expect(rowA.locator('del')).toHaveText(formatPrice(A.original * 2))
    await expect(rowA.getByRole('link', { name: A.name })).toHaveAttribute('href', `/products/${A.productId}`)
    await expect(bundleA).toContainText(`소계 ${formatPrice(2 * A.unit)} · 배송비 ${formatPrice(SHIPPING)}`)
    await expect(bundleB).toContainText(`소계 ${formatPrice(B.unit)} · 배송비 ${formatPrice(SHIPPING)}`)
    const totals = page.getByRole('region', { name: '장바구니 합계' })
    const expectTotals = async (product: number, shipping: number) => {
      await expect(totals.getByText('상품 금액').locator('..')).toContainText(formatPrice(product))
      await expect(totals.getByText('배송비').locator('..')).toContainText(formatPrice(shipping))
      await expect(totals.getByText('결제 예정 금액').locator('..')).toContainText(formatPrice(product + shipping))
    }
    await expectTotals(expected.product, expected.shipping)
    // 묶음 선택을 풀면 그 판매자의 상품 금액과 배송비가 빠진다
    await bundleB.getByRole('checkbox', { name: `${B.brand} 묶음 선택` }).uncheck()
    await expectTotals(2 * A.unit, SHIPPING)
    await expect(totals.getByRole('link', { name: '1개 주문하기' })).toBeVisible()
    await bundleB.getByRole('checkbox', { name: `${B.brand} 묶음 선택` }).check()
    await expectTotals(expected.product, expected.shipping)
    await shot(page, info, 'cart')
    await totals.getByRole('link', { name: '2개 주문하기' }).click()
    await expect(page).toHaveURL(/\/checkout\/cart\?skuIds=/)
  })

  test('결제(가짜 토스 pk-ok): 결제 금액 = 상품 − 할인 + 판매자 수 × 3,000원, 화면 값 = 서버 값', async ({ page, request }, info) => {
    test.setTimeout(120000)
    await installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-ok' })
    await signIn(page, buyer)
    await page.goto('/cart')
    await page.getByRole('region', { name: '장바구니 합계' }).getByRole('link', { name: '2개 주문하기' }).click()
    // 장바구니에서 주문하면 주문서가 바로 만들어지고, 쿠폰을 고르면 서버가 금액을 다시 계산한다.
    await expect(page).toHaveURL(/\/order-sheets\/[^/?]+$/)
    await page.getByRole('combobox', { name: new RegExp(`${B.name}.*쿠폰`) }).selectOption({ index: 1 })
    await expect(page.getByRole('region', { name: '결제 정보' }).getByText('쿠폰 할인')).toBeVisible()
    buyer.number = new URL(page.url()).pathname.split('/').pop()!
    // 서버가 다시 계산한 값이 화면과 같다
    const server = await orderOf(request, buyer)
    expect(server).toMatchObject({ totalAmount: expected.product, discountAmount: expected.discount, shippingFee: expected.shipping, paymentAmount: expected.pay })
    const pay = page.getByRole('region', { name: '결제 정보' })
    await expect(pay.getByText('상품 금액').locator('..')).toContainText(formatPrice(server.totalAmount))
    await expect(pay.getByText('쿠폰 할인').locator('..')).toContainText(`-${formatPrice(server.discountAmount)}`)
    await expect(pay.getByText('배송비').locator('..')).toContainText(formatPrice(server.shippingFee))
    await expect(pay.getByText('결제 금액').locator('..')).toContainText(formatPrice(server.paymentAmount))
    await shot(page, info, 'order-sheet')
    await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
    await page.getByRole('button', { name: `${formatPrice(server.paymentAmount)} 결제하기`, exact: true }).click()
    await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
    await page.getByRole('link', { name: '주문 상세 보기', exact: true }).click()
    await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
    const detail = page.getByRole('region', { name: '결제 정보' })
    await expect(detail.getByText('배송비').locator('..')).toContainText(formatPrice(expected.shipping))
    await expect(page.getByText(formatPrice(expected.pay)).first()).toBeVisible()
    const paid = await orderOf(request, buyer)
    expect(paid).toMatchObject({ status: 'PAID', paymentAmount: expected.pay, shippingFee: expected.shipping })
    await shot(page, info, 'order-paid')
  })
  test('환불: 일부 환불은 배송비 없음, 그 판매자 상품이 전부 환불되면 배송비 3,000원 포함, 환불 상세의 배송비 줄', async ({ page, request }, info) => {
    test.setTimeout(240000)
    await signIn(page, buyer)
    const order = await orderOf(request, buyer)
    const itemOf = (productId: number) => order.items.find((item: { productId: number }) => item.productId === productId)
    const refunds = async () => (await (await request.get(`${core}/orders/${buyer.number}/refunds`, { headers: buyer.headers })).json()).data as { requestId: number; status: string; amount: number; shippingAmount?: number }[]

    /** 주문 상세에서 환불 신청 창을 열고(대상 품목 미리 선택, quantity 로 수량 조정) 접수한 환불이 끝날 때까지 기다린다. */
    async function refund(productId: number, quantity: number, amount: number, name: string) {
      const item = itemOf(productId)
      await page.goto(`/order-sheets/${buyer.number}?refund=${item.orderItemId}`)
      const panel = page.getByRole('region', { name: '환불 신청', exact: true })
      await expect(panel).toBeVisible()
      const stepper = panel.getByRole('group', { name: `${name} 환불 수량` })
      while (Number(await stepper.getByRole('status').textContent()) > quantity) await stepper.getByRole('button', { name: '수량 줄이기' }).click()
      await panel.getByRole('button', { name: '환불 신청', exact: true }).click()
      const posted = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith(`/orders/${buyer.number}/refunds`))
      await panel.getByRole('button', { name: '환불 신청하기', exact: true }).click()
      const response = await posted
      expect(response.status(), await response.text()).toBeLessThan(300)
      expect(response.request().headers()['x-idempotency-key']).toBeTruthy()
      expect(response.request().postDataJSON()).toEqual({ items: [{ orderItemId: item.orderItemId, quantity }] })
      await expect(page.getByText(new RegExp(`환불을 (접수|완료)했어요. 환불 금액은 ${formatPrice(amount)}이에요.`))).toBeVisible()
      await expect.poll(async () => (await refunds()).find(r => r.amount === amount)?.status, { timeout: 60000, intervals: [1000, 2000, 3000] }).toBe('SUCCEEDED')
      return (await refunds()).find(r => r.amount === amount)!
    }
    const detail = async (requestId: number, amount: number, shipping: number) => {
      await page.goto(`/payment-groups/${buyer.number}/refunds/${requestId}`)
      const info = page.getByRole('region', { name: '환불 정보' })
      await expect(info.getByText('환불 금액').locator('..')).toContainText(formatPrice(amount))
      if (shipping) await expect(info.getByText('배송비 환불').locator('..')).toContainText(formatPrice(shipping))
      else await expect(page.getByText('배송비 환불')).toHaveCount(0)
    }

    // 1) 판매자 A 상품 2개 중 1개: 상품값만(21,000원), 배송비 없음
    const partial = await refund(A.productId, 1, A.unit, A.name)
    expect(partial.shippingAmount ?? 0).toBe(0)
    await detail(partial.requestId, A.unit, 0)
    await shot(page, info, 'refund-partial')
    // 2) 판매자 B 상품 전부: 상품값 − 쿠폰 + 배송비 1회
    const full = await refund(B.productId, 1, B.unit - B_COUPON + SHIPPING, B.name)
    expect(full.shippingAmount).toBe(SHIPPING)
    await detail(full.requestId, B.unit - B_COUPON + SHIPPING, SHIPPING)
    await shot(page, info, 'refund-full-seller')
    // 3) A 의 남은 1개: 이제 A 상품이 전부 환불되므로 배송비 포함
    const last = await refund(A.productId, 1, A.unit + SHIPPING, A.name)
    expect(last.shippingAmount).toBe(SHIPPING)
    await detail(last.requestId, A.unit + SHIPPING, SHIPPING)
    await expect.poll(async () => (await orderOf(request, buyer)).items.map((i: { status: string }) => i.status)).toEqual(['REFUNDED', 'REFUNDED'])
    // 환불 합계 = 결제 금액
    expect((await refunds()).reduce((sum, r) => sum + r.amount, 0)).toBe(expected.pay)
    // 주문 상세 환불 내역에서 환불 상세로 간다
    await page.goto(`/order-sheets/${buyer.number}`)
    await expect(page.getByRole('region', { name: /환불 내역/ }).getByRole('article')).toHaveCount(3)
    await page.getByRole('region', { name: '환불 내역' }).getByRole('link', { name: '환불 상세 보기' }).first().click()
    await expect(page.getByRole('heading', { name: '환불 상세', exact: true })).toBeVisible()
  })

  test('마이페이지: 메뉴 이동, 쿠폰·알림 숫자, 주문 현황(고정값), 최근 주문 5건', async ({ page, request }, info) => {
    // 샘플 구매자(결제 완료 주문 6건)로 5건 제한과 숫자를 서버 값과 맞춘다. 읽기만 한다.
    const sample = { email: 'user@local.test', password: 'user' }
    const headers = await bearer(request, sample.email, sample.password)
    await signIn(page, sample)
    const menu = page.getByRole('navigation', { name: '마이페이지 메뉴' })
    for (const [name, href] of [['주문 내역', '/orders/lookup'], ['취소·환불 내역', '/orders/claims'], ['장바구니', '/cart'], ['알림 신청 목록', '/notifications/subscriptions'], ['알림함', '/notifications'], ['쿠폰함', '/coupons']]) {
      await expect(menu.getByRole('link', { name, exact: true })).toHaveAttribute('href', href)
      await menu.getByRole('link', { name, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`${href}$`))
      await page.goto('/account')
    }
    const coupons = (await (await request.get(`${core}/me/coupons?page=0&size=50`, { headers })).json()).data as { status: string; expiresAt: string }[]
    const unread = (await (await request.get('/api/notification/v1/notifications/unread-count', { headers })).json()).data.unreadCount as number
    const summary = page.getByLabel('요약')
    await expect(summary).toContainText(`사용 가능한 쿠폰${coupons.filter(c => c.status === 'AVAILABLE' && Date.parse(c.expiresAt) > Date.now()).length}장`)
    await expect(summary).toContainText(`안 읽은 알림${unread}건`)
    // 주문 현황은 고정값이다(상태별 건수 API 가 없다)
    const counts = page.getByRole('region', { name: '주문 현황' }).getByRole('listitem')
    await expect(counts).toHaveText(['결제 대기1', '결제 완료2', '배송 준비중0', '배송중0', '배송 완료0'])
    // 최근 주문은 최대 5건, 서버 최신순과 같다
    const list = (await (await request.get(`${core}/orders?page=0&size=5`, { headers })).json()).data
    expect(list.totalElements).toBeGreaterThanOrEqual(6)
    const recent = page.getByRole('region', { name: '최근 주문' })
    await expect(recent.getByRole('listitem')).toHaveCount(5)
    for (const [index, order] of list.items.entries()) {
      const row = recent.getByRole('listitem').nth(index)
      await expect(row.getByRole('link')).toHaveAttribute('href', `/order-sheets/${order.orderNumber}`)
      await expect(row).toContainText(formatPrice(order.paymentAmount))
    }
    await shot(page, info, 'mypage')
    // 방금 환불을 마친 구매자: 최근 주문에 '전체 환불'
    await menu.getByRole('button', { name: '로그아웃' }).click()
    await expect(page).toHaveURL(/\/login/)
    await signIn(page, buyer)
    await expect(page.getByRole('region', { name: '최근 주문' }).getByRole('listitem')).toHaveCount(1)
    await expect(page.getByRole('region', { name: '최근 주문' })).toContainText(`${formatPrice(expected.pay)}`)
    await expect(page.getByRole('region', { name: '최근 주문' })).toContainText('전체 환불')
  })
  test('버그 수정: 알림을 누르면 읽음 처리, 탈퇴 비밀번호가 틀려도 로그인 유지', async ({ page, request, apiFailures }, info) => {
    await signIn(page, buyer)
    // 주문·환불 알림은 Kafka 로 들어오므로 도착할 때까지 기다린다
    const unread = async () => (await (await request.get('/api/notification/v1/notifications/unread-count', { headers: buyer.headers })).json()).data.unreadCount as number
    await expect.poll(unread, { timeout: 60000, intervals: [1000, 2000, 3000] }).toBeGreaterThan(0)
    const before = await settled(unread, { timeout: 30000 })
    await page.goto('/notifications')
    const first = page.getByRole('listitem').filter({ has: page.getByText('새 알림') }).first()
    await expect(first).toBeVisible()
    const read = page.waitForResponse(r => r.request().method() === 'POST' && /\/notifications\/[^/]+\/read$/.test(new URL(r.url()).pathname))
    await first.getByRole('link').click()
    expect((await read).status()).toBeLessThan(300)
    await expect.poll(unread).toBe(before - 1)
    await expect(page.getByRole('link', { name: `알림함, 안 읽은 알림 ${before - 1}개`, exact: true })).toBeVisible()
    await shot(page, info, 'notification-read')

    // 탈퇴: 비밀번호가 틀리면 오류를 보이고 로그인 상태를 유지한다(401 이 로그아웃으로 이어지지 않는다)
    await page.goto('/account')
    apiFailures.allow({ method: 'DELETE', path: /\/api\/member\/v1\/members\/me$/, status: 401 })
    await page.getByRole('button', { name: '회원 탈퇴', exact: true }).click()
    await page.getByLabel('현재 비밀번호').fill('wrong-password')
    await page.getByRole('button', { name: '탈퇴 확정' }).click()
    // Member 는 틀린 비밀번호에 401 "인증이 필요합니다."를 돌려준다. 화면은 이 문구를 오류로 보인다.
    await expect(page.getByRole('alert').filter({ hasText: '인증이 필요합니다.' })).toBeVisible()
    await expect(page).not.toHaveURL(/\/login/)
    await page.reload()
    await expect(page.getByRole('heading', { name: '마이페이지', exact: true })).toBeVisible()
    await shot(page, info, 'withdraw-wrong-password')
  })
})
