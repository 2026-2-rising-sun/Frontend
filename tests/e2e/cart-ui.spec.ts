import { test, expect } from '@playwright/test'
import { fakeCore, login } from './support/fakeOrders'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/notification/**', route => route.fulfill({ json: { success: true, data: { unreadCount: 0 } } }))
})

const row = (id: number, sellerId: string, brandName: string, extra = {}) => ({
  skuId: id, productId: id + 50, quantity: 1, unitPrice: 10000, available: 9, status: 'ORDERABLE', sellerId, brandName,
  product: { version: 3, name: `상품 ${id}`, imageUrl: null, options: [] }, ...extra,
})

test('장바구니는 판매자별로 묶어 묶음마다 배송비를 보이고, 묶음 선택·합계·상품 링크·정가를 맞춰 보여 준다', async ({ page }) => {
  await fakeCore(page, { cart: [row(1, 's1', '드넬'), row(2, 's2', '모아', { unitPrice: 8000, originalPrice: 10000 }), row(3, 's1', '드넬', { quantity: 2 })] })
  await login(page); await page.goto('/cart')
  const dnel = page.getByRole('region', { name: '드넬 묶음' }); const moa = page.getByRole('region', { name: '모아 묶음' })
  await expect(dnel.getByText('배송비 3,000원')).toBeVisible()
  await expect(dnel.getByText('소계 30,000원')).toBeVisible()
  await expect(dnel.getByRole('region')).toHaveCount(2); await expect(moa.getByRole('region')).toHaveCount(1)
  const summary = page.getByRole('region', { name: '장바구니 합계' })
  await expect(summary.getByText('38,000원', { exact: true }).first()).toBeVisible() // 상품 38,000
  await expect(summary.locator('dd').nth(1)).toHaveText('6,000원')
  await expect(summary.locator('dd').nth(2)).toHaveText('44,000원')
  // 묶음 선택을 풀면 그 판매자의 배송비도 빠진다.
  await dnel.getByLabel('드넬 묶음 선택').uncheck()
  await expect(dnel.getByLabel('상품 1 선택')).not.toBeChecked()
  await expect(dnel.getByText(/배송비/)).toHaveCount(0)
  await expect(moa.getByText('배송비 3,000원')).toBeVisible()
  await expect(summary.locator('dd').nth(1)).toHaveText('3,000원')
  await expect(summary.locator('dd').nth(2)).toHaveText('11,000원')
  await dnel.getByLabel('상품 1 선택').check()
  await expect(dnel.getByText('배송비 3,000원')).toBeVisible()
  await expect(dnel.getByLabel('드넬 묶음 선택')).not.toBeChecked()
  await dnel.getByLabel('상품 3 선택').check()
  await expect(dnel.getByLabel('드넬 묶음 선택')).toBeChecked()
  await expect(page.getByRole('link', { name: '3개 주문하기', exact: true })).toBeVisible()
  // 상품 링크와 정가 취소선은 정가가 더 클 때만.
  await expect(moa.getByRole('link', { name: '상품 2' })).toHaveAttribute('href', '/products/52')
  await expect(moa.locator('del')).toHaveText('10,000원')
  await expect(dnel.locator('del')).toHaveCount(0)
})
