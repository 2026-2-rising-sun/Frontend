import { expect, test, type Page, type Route } from '@playwright/test'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF1cAAAAASUVORK5CYII=', 'base64')
const option = (value: string) => [{ type: 'COLOR', value }]
const result = {
  productId: 42, version: 1, name: '통합 등록 상품', description: '상품 설명', category: null, mainImageUrl: '/image', status: 'READY',
  skus: [{ skuId: 81, options: option('검정'), price: 1200, available: 7 }, { skuId: 82, options: option('흰색'), price: 1400, available: 0 }],
}
const image = { name: 'product.png', mimeType: 'image/png', buffer: png }

async function setup(page: Page, register: (route: Route) => Promise<void>) {
  await page.route(/\/api\/(member|commercecore|notification|catalog|live)\//, async route => {
    const path = new URL(route.request().url()).pathname
    const json = (data: unknown) => route.fulfill({ json: { success: true, data } })
    if (path.endsWith('/seller/products/registrations')) return register(route)
    if (path.endsWith('/members/me')) return json({ memberId: 'seller', email: 'seller@test.dev', displayName: '판매자', roles: ['SELLER'] })
    if (path.includes('/auth/')) return json({ accessToken: 'test-token', refreshToken: 'test-refresh' })
    if (path.endsWith('/seller/products')) return json({ items: [], page: 0, size: 20, totalElements: 0 })
    if (path.includes('/notification/')) return json({ unreadCount: 0 })
    // 생성 완료가 GET 성공에 의존하면 이 응답으로 실패한다.
    return route.fulfill({ status: 503, json: { message: '조회 반영 지연' } })
  })
  await page.goto('/login')
  await page.getByLabel('아이디 또는 이메일').fill('seller')
  await page.getByLabel('비밀번호', { exact: true }).fill('seller')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByRole('heading', { name: '상품 관리', exact: true })).toBeVisible()
  await page.goto('/seller/products/new')
  await expect(page.getByRole('heading', { name: '상품 등록', exact: true })).toBeVisible()
}

async function fill(page: Page, multiple = true) {
  await page.getByLabel('상품명', { exact: true }).fill('통합 등록 상품')
  await page.getByLabel('카테고리', { exact: true }).selectOption({ label: '패션' })
  await page.getByLabel('상품 설명', { exact: true }).fill('상품 설명')
  await page.getByLabel('대표 이미지', { exact: true }).setInputFiles(image)
  await page.getByLabel('색상', { exact: true }).check({ force: true })
  await page.getByLabel('색상 1', { exact: true }).fill('검정')
  await page.getByLabel('판매 가격 1(원)', { exact: true }).fill('1200')
  await page.getByLabel('초기 재고 1(개)', { exact: true }).fill('7')
  if (multiple) {
    await page.getByRole('button', { name: '옵션 추가', exact: true }).click()
    await page.getByLabel('색상 2', { exact: true }).fill('흰색')
    await page.getByLabel('판매 가격 2(원)', { exact: true }).fill('1400')
    await page.getByLabel('초기 재고 2(개)', { exact: true }).fill('0')
  }
}

const submit = (page: Page) => page.getByRole('button', { name: '상품 등록', exact: true }).click()

test('다중 옵션·품절을 한 번 등록하고 조회 지연·새로고침에도 성공 결과를 유지한다', async ({ page }) => {
  let count = 0
  await setup(page, async route => {
    count++
    if (count === 2) return route.abort('failed')
    expect(route.request().headers()['content-type']).toContain('multipart/form-data; boundary=')
    const body = route.request().postDataBuffer()!.toString()
    expect(body).toContain('name="file"; filename="product.png"')
    expect(body).toContain('name="request"')
    expect(body).toContain('Content-Type: application/json')
    expect(body).toContain('"category":"FASHION"')
    expect(body).toContain('"brandName":"판매자"')
    expect(body).toContain('{"options":[{"type":"COLOR","value":"흰색"}],"price":1400,"initialStock":0}')
    await route.fulfill({ status: 201, json: { success: true, data: result } })
  })
  await fill(page)
  await submit(page)
  await expect(page.getByRole('heading', { name: '상품 등록 완료', exact: true })).toBeVisible()
  const options = page.getByRole('table', { name: '등록된 판매 옵션' })
  await expect(options.getByRole('row')).toHaveCount(3) // 머리글 포함
  await expect(options.getByRole('row', { name: /검정/ })).toContainText('1,200원')
  await expect(options.getByRole('row', { name: /흰색/ })).toContainText('1,400원')
  await expect(options.getByText('품절', { exact: true })).toBeVisible()
  await expect(page.getByText('곧 판매가 시작돼요.', { exact: false })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '상품 등록 완료', exact: true })).toBeVisible()
  expect(count).toBe(1)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: 'test-results/product-registration-mobile.png', fullPage: true })
  await page.getByRole('button', { name: '다른 상품 등록', exact: true }).click()
  await expect(page.getByLabel('상품명', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('카테고리', { exact: true })).toHaveValue('')
  await fill(page, false)
  await page.getByLabel('대표 이미지', { exact: true }).setInputFiles({ ...image, name: 'second.png' })
  await submit(page)
  await expect(page.getByRole('button', { name: '다시 시도', exact: true })).toBeEnabled()
  await expect(page.getByText('등록 결과를 확인하지 못했어요', { exact: true })).toBeVisible()
})

test('응답 유실 후 입력을 복구하고 같은 파일로 같은 키를 재전송한다', async ({ page }) => {
  const keys: string[] = []
  await setup(page, async route => {
    keys.push(route.request().headers()['x-idempotency-key'])
    if (keys.length === 1) return route.abort('failed')
    await route.fulfill({ status: 201, json: { success: true, data: { ...result, skus: [result.skus[0]] } } })
  })
  await fill(page, false)
  await submit(page)
  await expect(page.getByRole('button', { name: '다시 시도', exact: true })).toBeEnabled()
  await page.reload()
  await expect(page.getByLabel('상품명', { exact: true })).toHaveValue('통합 등록 상품')
  await expect(page.getByLabel('카테고리', { exact: true })).toHaveValue('FASHION')
  await expect(page.getByText('이미지(product.png)를 다시 선택하고 다시 시도를 눌러 주세요.', { exact: true })).toBeVisible()
  await expect(page.getByLabel('판매 가격 1(원)', { exact: true })).toBeDisabled()
  await page.getByLabel('대표 이미지', { exact: true }).setInputFiles({ ...image, buffer: Buffer.from('different') })
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  expect(keys).toHaveLength(1)
  await page.getByLabel('대표 이미지', { exact: true }).setInputFiles(image)
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(page.getByRole('heading', { name: '상품 등록 완료', exact: true })).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
})

test('같은 이벤트 루프에서 두 번 제출해도 생성 요청을 한 번만 보낸다', async ({ page }) => {
  let count = 0
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await setup(page, async route => {
    count++
    await gate
    await route.fulfill({ status: 201, json: { success: true, data: result } })
  })
  await fill(page)
  await page.locator('form').evaluate(form => {
    ;(form as HTMLFormElement).requestSubmit()
    ;(form as HTMLFormElement).requestSubmit()
  })
  await expect.poll(() => count).toBe(1)
  await expect(page.getByLabel('상품명', { exact: true })).toBeDisabled()
  release()
  await expect(page.getByRole('heading', { name: '상품 등록 완료', exact: true })).toBeVisible()
  expect(count).toBe(1)
})

test('입력·옵션 중복·파일 오류를 서버 호출 전에 안내한다', async ({ page }) => {
  let count = 0
  await setup(page, async route => { count++; await route.fulfill({ status: 500, json: {} }) })
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('상품명')
  await page.getByLabel('상품명', { exact: true }).fill('상품')
  await page.getByLabel('상품 설명', { exact: true }).fill('설명')
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('카테고리를 선택해 주세요.')
  await fill(page)
  await page.getByLabel('색상 2', { exact: true }).fill(' 검정 ')
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('같은 옵션 조합')
  await page.getByLabel('색상 2', { exact: true }).fill('흰색')
  await page.getByLabel('초기 재고 2(개)', { exact: true }).fill('2147483648')
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('초기 재고')
  await page.getByLabel('초기 재고 2(개)', { exact: true }).fill('0')
  await page.getByLabel('판매 가격 2(원)', { exact: true }).fill('1.5')
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('가격')
  await page.getByLabel('대표 이미지', { exact: true }).setInputFiles({ name: 'wrong.gif', mimeType: 'image/gif', buffer: png })
  await expect(page.getByText('JPG, PNG 이미지만 등록할 수 있어요.')).toBeVisible()
  expect(count).toBe(0)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('서버 입력 거절은 수정 가능하고 키 충돌은 기존 요청을 보존한다', async ({ page }) => {
  const keys: string[] = []
  await setup(page, async route => {
    keys.push(route.request().headers()['x-idempotency-key'])
    return keys.length === 1
      ? route.fulfill({ status: 400, json: { code: 'INVALID_REQUEST', message: '입력값을 확인해 주세요.' } })
      : route.fulfill({ status: 409, json: { code: 'CONFLICT', message: '다른 등록 내용' } })
  })
  await fill(page)
  await submit(page)
  await expect(page.getByLabel('상품명', { exact: true })).toBeEnabled()
  await page.getByLabel('상품명', { exact: true }).fill('수정한 상품')
  await submit(page)
  await expect(page.getByRole('alert')).toContainText('이전 등록 내용과 달라요')
  expect(keys).toHaveLength(2)
  expect(keys[1]).not.toBe(keys[0])
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect.poll(() => keys.length).toBe(3)
  expect(keys[2]).toBe(keys[1])
})

const PRODUCTS = '/api/catalog/v1/seller/products'
/** 수정 화면이 읽는 본인 상품 목록과 변경 요청을 흉내 낸다. */
async function seller(page: Page, options: { status?: string; category?: string; stockFailure?: 'unknown' | 'network' } = {}) {
  const product = { ...structuredClone(result), status: options.status ?? 'ON_SALE', category: options.category ?? null }
  const changes: { method: string; path: string; body?: unknown }[] = []
  let deleted = false
  await setup(page, async () => { throw new Error('기존 상품 수정에서 등록 호출 금지') })
  await page.route('**/api/catalog/v1/seller/**', route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method()
    if (method === 'GET') return route.fulfill({ json: { items: deleted ? [] : [product], page: 0, size: 100, totalElements: deleted ? 0 : 1 } })
    const multipart = method === 'PATCH'
    changes.push({ method, path: path.slice(PRODUCTS.length) + url.search, body: multipart ? request.postDataBuffer()!.toString() : request.postDataJSON() })
    if (multipart) { product.version++; product.name = '수정한 상품'; return route.fulfill({ json: product }) }
    if (method === 'DELETE') deleted = true
    if (path.endsWith('/price')) product.skus[0].price = request.postDataJSON().price
    if (path.endsWith('/stock-adjustments') && options.stockFailure) return options.stockFailure === 'network' ? route.abort('failed')
      : route.fulfill({ status: 503, json: { success: false, data: null, error: { code: 'SERVICE_UNAVAILABLE', message: '재고가 변경됐는지 확인하지 못했습니다. 현재 재고를 먼저 확인해 주세요.' } } })
    return route.fulfill({ status: 204 })
  })
  await page.goto('/seller/products/42')
  return changes
}

test('수정 화면에 바로 들어와도 기본정보와 옵션별 가격·재고를 바꾸고 상품을 삭제한다', async ({ page }) => {
  const changes = await seller(page)
  await expect(page.getByRole('button', { name: /판매 시작|비공개/ })).toHaveCount(0)
  await page.getByLabel('상품명', { exact: true }).fill('수정한 상품')
  await expect(page.getByLabel('카테고리', { exact: true })).toHaveValue('')
  await page.getByLabel('카테고리', { exact: true }).selectOption({ label: '뷰티' })
  await page.getByLabel('대표 이미지', { exact: true }).setInputFiles(image)
  await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click()
  await expect(page.getByText('기본 정보를 저장했어요.', { exact: true })).toBeVisible()
  await expect(page.getByLabel('상품명', { exact: true })).toHaveValue('수정한 상품')
  expect(changes[0]).toMatchObject({ method: 'PATCH', path: '/42' })
  expect(changes[0].body).toContain('{"version":1,"name":"수정한 상품","description":"상품 설명","category":"BEAUTY","brandName":"판매자"}')
  expect(changes[0].body).toContain('filename="product.png"')

  await page.getByLabel('검정 판매 가격(원)', { exact: true }).fill('1500')
  await page.getByRole('button', { name: '검정 가격 변경', exact: true }).click()
  await expect(page.getByText('가격을 변경했어요.', { exact: true })).toBeVisible()
  await expect(page.getByLabel('검정 판매 가격(원)', { exact: true })).toHaveValue('1500')
  await page.getByLabel('흰색 재고 추가·차감(개)', { exact: true }).fill('-2')
  await page.getByRole('button', { name: '흰색 재고 변경', exact: true }).click()
  await expect(page.getByText('재고를 변경했어요. 잠시 뒤 화면에 반영돼요.', { exact: true })).toBeVisible()
  await expect(page.getByLabel('흰색 재고 추가·차감(개)', { exact: true })).toHaveValue('')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await page.getByRole('button', { name: '상품 삭제', exact: true }).click()
  expect(changes).toHaveLength(3) // 확인 전에는 삭제하지 않는다
  await page.getByRole('button', { name: '삭제하기', exact: true }).click()
  await expect(page).toHaveURL(/\/seller\/products$/)
  expect(changes.slice(1)).toEqual([
    { method: 'PUT', path: '/42/skus/81/price', body: { price: 1500 } },
    { method: 'POST', path: '/42/skus/82/stock-adjustments', body: { quantityDelta: -2 } },
    { method: 'DELETE', path: '/42?version=2', body: null },
  ])
})

test('카테고리를 고르지 않으면 보내지 않아 화면에 없는 분류가 바뀌지 않는다', async ({ page }) => {
  const changes = await seller(page, { category: 'KIDS' })
  await expect(page.getByLabel('카테고리', { exact: true })).toHaveValue('')
  await page.getByRole('button', { name: '기본 정보 저장', exact: true }).click()
  await expect(page.getByText('기본 정보를 저장했어요.', { exact: true })).toBeVisible()
  expect(changes[0].body).not.toContain('category')
})

for (const [stockFailure, message] of [['unknown', '재고가 변경됐는지 확인하지 못했습니다. 현재 재고를 먼저 확인해 주세요.'], ['network', '재고가 변경됐는지 확인하지 못했어요. 현재 재고를 먼저 확인해 주세요.']] as const) {
  test(`재고 변경 결과를 모르면(${stockFailure}) 안내만 하고 다시 보내지 않는다`, async ({ page }) => {
    const changes = await seller(page, { stockFailure })
    await page.getByLabel('검정 재고 추가·차감(개)', { exact: true }).fill('3')
    await page.getByRole('button', { name: '검정 재고 변경', exact: true }).click()
    await expect(page.getByText(message, { exact: true })).toBeVisible()
    await expect(page.getByLabel('검정 재고 추가·차감(개)', { exact: true })).toHaveValue('')
    await expect(page.getByRole('button', { name: '검정 재고 변경', exact: true })).toBeDisabled()
    expect(changes).toHaveLength(1)
  })
}

test('판매 준비 중인 상품은 가격·재고를 잠그고, 없는 상품은 찾을 수 없다고 안내한다', async ({ page }) => {
  await seller(page, { status: 'READY' })
  await expect(page.getByText('판매 준비 중이에요', { exact: true })).toBeVisible()
  await expect(page.getByLabel('검정 판매 가격(원)', { exact: true })).toBeDisabled()
  await page.goto('/seller/products/99')
  await expect(page.getByText('찾을 수 없어요', { exact: true })).toBeVisible()
})

for (const failure of ['서버 실패', '잘못된 성공 응답']) {
  test(`${failure} 뒤에도 새 키 없이 동일 요청으로 복구한다`, async ({ page }) => {
    const keys: string[] = []
    await setup(page, async route => {
      keys.push(route.request().headers()['x-idempotency-key'])
      if (keys.length === 1) return failure === '서버 실패'
        ? route.fulfill({ status: 500, json: { message: '저장 결과를 확인하지 못했어요.' } })
        : route.fulfill({ status: 201, json: { success: true, data: { productId: 42 } } })
      return route.fulfill({ status: 201, json: { success: true, data: { ...result, skus: [result.skus[0]] } } })
    })
    await fill(page, false)
    await page.getByLabel('초기 재고 1(개)', { exact: true }).press('Enter')
    await expect(page.getByRole('button', { name: '다시 시도', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: '다시 시도', exact: true }).click()
    await expect(page.getByRole('heading', { name: '상품 등록 완료', exact: true })).toBeVisible()
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])
  })
}
