import { expect, test, type Page } from '@playwright/test'

// 상품 카드 무료배송 문구 A/B(Frontend#96). 배정 API 가 준 그룹대로 문구를 보이고, 모르면 지금 문구(A)를 보인다.
// 1번은 기본형 카드라 무료배송 칩을 그린다. 카테고리 목록 위 무료배송 필터 칩은 실험 대상이 아니다.
const products = [
  {
    productId: 1,
    name: '국내산 냉장 삼겹살 1kg',
    mainImageUrl: null,
    price: 17300,
    salesStatus: 'ON_SALE',
    available: 10,
    category: 'FOOD',
    freeShipping: true,
  },
  {
    productId: 4,
    name: '제주 감귤 3kg',
    mainImageUrl: null,
    price: 9000,
    salesStatus: 'ON_SALE',
    available: 10,
    category: 'FOOD',
  },
]

/** group 이 없으면 배정 API 가 500 으로 실패한다. 받은 배정 요청 주소를 모은다. */
async function fixture(page: Page, group?: 'A' | 'B') {
  const assignments: URL[] = []
  await page.route(/\/api\/(member|catalog|commercecore|live|notification)\//, (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/catalog/v1/experiments/benefit-label-v1/assignment')) {
      assignments.push(url)
      return group
        ? route.fulfill({
            json: {
              success: true,
              data: { experimentKey: 'benefit-label-v1', group },
              error: null,
            },
          })
        : route.fulfill({ status: 500, json: {} })
    }
    if (url.pathname.endsWith('/catalog/v1/products'))
      return route.fulfill({ json: { items: products, hasNext: false, nextCursor: null } })
    if (/\/products\/\d+\/coupons$/.test(url.pathname)) return route.fulfill({ json: [] })
    return route.fulfill({ status: 401 })
  })
  return assignments
}

test('B 그룹은 무료배송 상품 카드에 "배송비 0원"을 보이고, 필터 칩과 무료배송이 아닌 카드는 그대로다', async ({
  page,
}) => {
  const assignments = await fixture(page, 'B')
  await page.goto('/categories/food')
  const card = page.getByRole('link', { name: /국내산 냉장 삼겹살/ })
  await expect(card.getByText('배송비 0원', { exact: true })).toBeVisible()
  await expect(card.getByText('무료배송', { exact: true })).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: /제주 감귤/ }).getByText(/배송비 0원|무료배송/),
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: '무료배송' })).toBeVisible()
  // 비회원은 visitorId 를 싣고, 카드가 여럿이어도 한 번만 묻는다.
  expect(assignments).toHaveLength(1)
  expect(assignments[0].searchParams.get('visitorId')).toMatch(/^[0-9a-f-]{36}$/)
})

test('A 그룹은 지금 문구 "무료배송"을 보인다', async ({ page }) => {
  await fixture(page, 'A')
  await page.goto('/categories/food')
  const card = page.getByRole('link', { name: /국내산 냉장 삼겹살/ })
  await expect(card.getByText('무료배송', { exact: true })).toBeVisible()
  await expect(card.getByText('배송비 0원', { exact: true })).toHaveCount(0)
})

test('배정을 받지 못하면 지금 문구 "무료배송"을 보인다', async ({ page }) => {
  const assignments = await fixture(page)
  await page.goto('/categories/food')
  await expect.poll(() => assignments.length).toBe(1)
  const card = page.getByRole('link', { name: /국내산 냉장 삼겹살/ })
  await expect(card.getByText('무료배송', { exact: true })).toBeVisible()
  await expect(card.getByText('배송비 0원', { exact: true })).toHaveCount(0)
})
