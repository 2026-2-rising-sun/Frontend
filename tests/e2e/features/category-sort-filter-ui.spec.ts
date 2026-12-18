import { expect, test, type Page } from '@playwright/test'

// 카테고리 목록의 정렬(기본 랭킹순)과 필터 표가 주소와 요청에 담기는지 본다.
const products = [
  { productId: 1, name: '국내산 냉장 삼겹살 1kg', mainImageUrl: null, price: 17300, salesStatus: 'ON_SALE', available: 10, category: 'FOOD', freeShipping: true },
  { productId: 2, name: '제주 감귤 3kg', mainImageUrl: null, price: 9000, salesStatus: 'ON_SALE', available: 10, category: 'FOOD' },
]

async function fixture(page: Page) {
  const requests: URL[] = []
  await page.route(/\/api\/(member|catalog|commercecore|live|notification)\//, route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/catalog/v1/products')) {
      requests.push(url)
      return route.fulfill({ json: { items: products, hasNext: false, nextCursor: null } })
    }
    if (/\/products\/\d+\/coupons$/.test(url.pathname)) return route.fulfill({ json: [] })
    return route.fulfill({ status: 401 })
  })
  return { last: () => requests.at(-1)!.searchParams }
}

test('카테고리 목록은 랭킹순이 기본이고, 정렬 창에서 고른 순서로 다시 불러온다', async ({ page }) => {
  const api = await fixture(page)
  await page.goto('/categories/food')
  const sort = page.getByRole('button', { name: '정렬: 랭킹순' })
  await expect(sort).toBeVisible()
  await expect.poll(() => api.last().get('sort')).toBe('RANKING') // 서버 기본값은 최신순이라 랭킹순도 보낸다
  await sort.click()
  const dialog = page.getByRole('dialog', { name: '상품 정렬' })
  await expect(dialog.getByRole('radio')).toHaveCount(4)
  await expect(dialog.getByRole('radio', { name: /^랭킹순/ })).toBeChecked()
  await dialog.getByRole('radio', { name: '낮은 가격순' }).click() // 고르면 창이 바로 닫힌다
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/sort=PRICE_ASC/)
  await expect.poll(() => api.last().get('sort')).toBe('PRICE_ASC')
  await expect(page.getByRole('button', { name: '정렬: 낮은 가격순' })).toBeVisible()
})

test('필터 표의 브랜드·혜택·가격·재검색이 요청과 주소에 담긴다', async ({ page }) => {
  const api = await fixture(page)
  await page.goto('/categories/food')
  const table = page.getByRole('group', { name: '상품 필터' })
  await expect(table.getByRole('button', { name: '그린팜키친' })).toBeVisible()
  await expect(table.getByRole('button', { name: '무료배송' })).toHaveCount(0)
  await table.getByRole('button', { name: '그린팜키친' }).click()
  await expect.poll(() => api.last().get('brand')).toBe('그린팜키친')
  await table.getByRole('button', { name: '세일' }).click()
  await expect.poll(() => api.last().get('onSale')).toBe('true')
  await table.getByRole('button', { name: '오늘출발' }).click()
  await expect.poll(() => api.last().get('deliveryType')).toBe('TODAY')
  await table.getByRole('button', { name: '1만원 ~ 2만원' }).click()
  await expect.poll(() => [api.last().get('minPrice'), api.last().get('maxPrice')]).toEqual(['10000', '20000'])
  await table.getByLabel('결과 내 재검색').fill('삼겹살')
  await table.getByRole('button', { name: '검색' }).click()
  await expect.poll(() => api.last().get('q')).toBe('삼겹살')
  await expect(page).toHaveURL(/brand=.*sale=1.*today=1.*min=10000.*max=20000.*keyword=/)
  await table.getByRole('button', { name: '초기화' }).click()
  await expect.poll(() => [api.last().get('brand'), api.last().get('onSale'), api.last().get('deliveryType'), api.last().get('minPrice'), api.last().get('q')]).toEqual([null, null, null, null, null])
})

test('직접 입력한 가격은 검증하고, 필터 조합을 바꾸면 더보기 커서 없이 첫 페이지부터 다시 부른다', async ({ page }) => {
  const requests: URL[] = []
  await page.route(/\/api\/(member|catalog|commercecore|live|notification)\//, route => {
    const url = new URL(route.request().url())
    if (!url.pathname.endsWith('/catalog/v1/products')) return route.fulfill({ status: 401 })
    requests.push(url)
    const more = url.searchParams.has('cursor')
    return route.fulfill({ json: { items: [{ ...products[0], productId: more ? 2 : 1, name: more ? '다음 상품' : '첫 상품' }], hasNext: !more, nextCursor: more ? null : 'next' } })
  })
  await page.goto('/categories/food?brand=그린팜키친')
  await expect(page.getByRole('link', { name: /다음 상품/ })).toBeVisible() // 끝이 보이면 이어서 불러온다
  expect(requests.some(url => url.searchParams.has('cursor') && url.searchParams.get('brand') === '그린팜키친')).toBe(true)
  const table = page.getByRole('group', { name: '상품 필터' })
  await table.getByLabel('최소 가격(원)').fill('30000')
  await table.getByLabel('최대 가격(원)').fill('20000')
  await table.getByRole('button', { name: '적용' }).click()
  await expect(table.getByRole('alert')).toHaveText('최소 가격이 최대 가격보다 클 수 없어요.')
  await table.getByLabel('최대 가격(원)').fill('50000')
  const from = requests.length
  await table.getByRole('button', { name: '적용' }).click()
  await expect.poll(() => requests[from]?.searchParams.get('maxPrice')).toBe('50000')
  expect(requests[from].searchParams.has('cursor')).toBe(false)
  expect(requests[from].searchParams.get('brand')).toBe('그린팜키친')
  // 필터 변경 뒤 더보기 다음 페이지도 새 조건과 커서로 요청된다
  await expect.poll(() => requests.slice(from).find(url => url.searchParams.has('cursor'))?.searchParams.get('maxPrice')).toBe('50000')
  expect(requests.slice(from).find(url => url.searchParams.has('cursor'))?.searchParams.get('cursor')).toBe('next')
})

test('이 분류에 없는 브랜드가 주소에 있으면 서버로 보내지 않는다', async ({ page }) => {
  const api = await fixture(page)
  await page.goto('/categories/food?brand=볼트원')
  await expect(page.getByRole('link', { name: /삼겹살/ })).toBeVisible()
  expect(api.last().get('category')).toBe('FOOD')
  expect(api.last().has('brand')).toBe(false)
})

test('계약에 없는 세부 분류와 무료배송 조건은 옛 주소로 들어와도 보이거나 보내지 않는다', async ({ page }) => {
  const api = await fixture(page)
  await page.goto('/categories/food?sub=processed&free=1&sort=PRICE_ASC')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('식품')
  await expect.poll(() => api.last().get('sort')).toBe('PRICE_ASC')
  expect(api.last().get('category')).toBe('FOOD')
  expect(api.last().has('subcategory')).toBe(false)
  expect(api.last().has('freeShipping')).toBe(false)
  await expect(page.getByRole('navigation', { name: /세부 카테고리/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '무료배송' })).toHaveCount(0)
})

test('칩을 키보드로 눌러도 표가 다시 만들어지지 않아 포커스가 남고, 헤더에서 같은 분류를 다시 누르면 입력칸이 비워진다', async ({ page }) => {
  const api = await fixture(page)
  await page.goto('/categories/food')
  const table = page.getByRole('group', { name: '상품 필터' })
  const sale = table.getByRole('button', { name: '세일' })
  await sale.focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => api.last().get('onSale')).toBe('true')
  await expect(sale).toBeFocused()
  await table.getByLabel('결과 내 재검색').fill('삼겹살')
  await table.getByRole('button', { name: '검색' }).click()
  await expect(page).toHaveURL(/keyword=/)
  await expect(table.getByLabel('결과 내 재검색')).toHaveValue('삼겹살')
  await page.getByRole('banner').getByRole('link', { name: '식품' }).first().click()
  await expect(page).not.toHaveURL(/keyword=|sale=/)
  await expect(table.getByLabel('결과 내 재검색')).toHaveValue('')
})

test('초기화를 키보드로 눌러도 버튼에 포커스가 남고, 적용 전 입력도 비워진다', async ({ page }) => {
  const api = await fixture(page)
  await page.goto('/categories/food?sale=1')
  const table = page.getByRole('group', { name: '상품 필터' })
  await table.getByLabel('최소 가격(원)').fill('1000')
  await table.getByLabel('결과 내 재검색').fill('감귤')
  const reset = table.getByRole('button', { name: '초기화' })
  await reset.focus()
  await page.keyboard.press('Enter')
  await expect(page).not.toHaveURL(/sale=/)
  await expect.poll(() => api.last().get('onSale')).toBeNull()
  await expect(reset).toBeFocused()
  await expect(table.getByLabel('최소 가격(원)')).toHaveValue('')
  await expect(table.getByLabel('결과 내 재검색')).toHaveValue('')
})
