import { expect, test, type Page } from '@playwright/test'

async function sellerSession(page: Page) {
  await page.route('**/api/notification/**', route => route.fulfill({ json: { unreadCount: 0 } }))
  await page.route('**/api/commercecore/v1/cart/items', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/broadcasts/*/viewers', route => route.fulfill({ json: { broadcastId: 1, total: 2, measuredAt: new Date().toISOString(), expiresAfterSeconds: 60 } }))
  await page.route('**/api/member/**', route => route.fulfill({ json: {
    success: true,
    data: route.request().url().includes('/members/me')
      ? { memberId: 'seller', email: 'seller@test.dev', displayName: '판매자', roles: ['SELLER'] }
      : { accessToken: 'test-token', refreshToken: 'test-refresh' },
  } }))
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('seller')
  await page.getByLabel('비밀번호', { exact: true }).fill('seller')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '상품 관리', exact: true })).toBeVisible()
}
const product = (id: number, name: string, status: string, ...skus: [price: number, available: number][]) => ({
  productId: id, version: 1, name, description: '상품 설명', category: null, mainImageUrl: '', status,
  skus: skus.map(([price, available], i) => ({ skuId: id * 10 + i, options: skus.length > 1 ? [{ type: 'SIZE', value: String(i) }] : [], price, available })),
})

test('상품 목록은 옵션을 합친 가격·재고를 보여 주고, 더 불러온 상품까지 검색한다', async ({ page }) => {
  const requests: string[] = []
  await page.route('**/api/catalog/v1/seller/products?**', route => {
    const { search, searchParams } = new URL(route.request().url())
    requests.push(search)
    const second = searchParams.get('page') === '1'
    return route.fulfill({ json: { items: second ? [product(3, '추가 품절 상품', 'SOLD_OUT', [9000, 0])] : [product(1, '판매 중 상품', 'ON_SALE', [24000, 5], [26000, 7]), product(2, '준비 상품', 'READY', [1000, 0])], page: second ? 1 : 0, size: 2, totalElements: 3 } })
  })
  await sellerSession(page)
  const list = page.getByRole('region', { name: '상품 목록', exact: true })
  const selling = list.getByRole('row').filter({ hasText: '판매 중 상품' })
  await expect(selling).toContainText('24,000원부터')
  await expect(selling).toContainText('12개')
  await expect(list.getByRole('row').filter({ hasText: '준비 상품' })).toContainText('판매 준비')
  await expect(page.getByRole('group', { name: '판매 상태' })).toHaveCount(0)
  await page.getByLabel('상품 검색').fill('추가')
  await expect(page.getByText('더 보기를 눌러 이어서 찾아보세요.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '더 보기 (2/3)' }).click()
  await expect(list.getByRole('link', { name: '추가 품절 상품 관리' })).toHaveAttribute('href', '/seller/products/3')
  await expect(list.getByRole('row')).toHaveCount(2) // 머리글 포함
  expect(requests.at(-1)).toBe('?page=1&size=20')
  await page.reload()
  await expect(page.getByLabel('상품 검색')).toHaveValue('추가')
  await page.getByRole('button', { name: '검색 초기화' }).click()
  await expect(list.getByRole('row')).toHaveCount(3)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('상품 검색칸은 한글을 조합해 입력해도 글자가 그대로 남는다', async ({ page }) => {
  await page.route('**/api/catalog/v1/seller/products?**', route => route.fulfill({ json: { items: [product(1, '한글 상품', 'ON_SALE', [1000, 1]), product(2, '다른 상품', 'ON_SALE', [1000, 1])], page: 0, size: 20, totalElements: 2 } }))
  await sellerSession(page)
  const box = page.getByLabel('상품 검색')
  await box.click()
  const ime = await page.context().newCDPSession(page)
  for (const steps of [['ㅎ', '하', '한'], ['ㄱ', '그', '글']]) {
    for (const text of steps) await ime.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
    await ime.send('Input.insertText', { text: steps.at(-1)! })
  }
  await expect(box).toHaveValue('한글')
  await expect(page.getByText('검색 결과 1개', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\?q=%ED%95%9C%EA%B8%80$/)
  // 메뉴로 목록을 다시 열면 검색을 지운다.
  await page.getByRole('navigation', { name: '관리 메뉴' }).getByRole('link', { name: '상품 관리' }).click()
  await expect(box).toHaveValue('')
  await expect(page.getByText('전체 2개', { exact: true })).toBeVisible()
})

test('등록한 상품이 없는 경우와 조회 실패를 구분한다', async ({ page }) => {
  let fail = false
  await page.route('**/api/catalog/v1/seller/products?**', route => fail ? route.fulfill({ status: 503, json: { message: '상품 서버 점검 중' } })
    : route.fulfill({ json: { items: [], page: 0, size: 20, totalElements: 0 } }))
  await sellerSession(page)
  await expect(page.getByText('등록한 상품이 없어요', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '첫 상품 등록', exact: true })).toBeVisible()
  fail = true
  await page.getByRole('button', { name: '새로고침' }).click()
  await expect(page.getByText('불러오지 못했어요', { exact: true })).toBeVisible()
  await expect(page.getByText('등록한 상품이 없어요', { exact: true })).not.toBeVisible()
})

test('방송 상태를 서버에 전달하고 진행 중인 방송의 운영·시청 화면을 연결한다', { tag: '@live' }, async ({ page }) => {
  await page.route('**/api/catalog/v1/seller/products?**', route => route.fulfill({ json: { items: [], page: 0, size: 20, totalElements: 0 } }))
  await page.route('**/api/live/v1/seller/broadcasts?**', route => {
    const status = new URL(route.request().url()).searchParams.get('status')
    return route.fulfill({ json: { content: [{ id: 1, title: '라이브 특가 방송', status: status ?? 'LIVE', scheduledAt: '2026-10-17T19:00:00+09:00', startedAt: '2026-10-17T19:00:00+09:00', playbackUrl: null }], number: 0, size: 20, totalElements: 1, totalPages: 1 } })
  })
  await sellerSession(page)
  await page.getByRole('link', { name: '방송 관리', exact: true }).click()
  await expect(page.getByRole('link', { name: '라이브 특가 방송 방송 운영' })).toHaveAttribute('href', '/seller/lives/1')
  await expect(page.getByRole('link', { name: '시청 화면', exact: true })).toHaveAttribute('href', '/lives/1')
  await page.getByRole('button', { name: '준비 중', exact: true }).click()
  await expect(page.getByRole('link', { name: '라이브 특가 방송 방송 준비' })).toBeVisible()
  await expect(page.getByRole('link', { name: '시청 화면', exact: true })).not.toBeVisible()
})
