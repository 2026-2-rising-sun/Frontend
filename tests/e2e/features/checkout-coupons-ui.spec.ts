import { test, expect } from '@playwright/test'
import { fail, fakeCore, item, login, order } from '../support/fakeOrders'

const coupon = (id: string, name: string, skuIds: number[], overrides = {}) => ({ id, couponId: `policy-${id}`, name, fixedDiscount: 1000, status: 'AVAILABLE', claimedAt: '2026-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z', skuIds, ...overrides })

test('품목마다 쓸 수 있는 쿠폰만 고르고 memberCouponId를 보내며, 한 장은 한 품목에만 쓴다', async ({ page }) => {
  const { sent } = await fakeCore(page, {
    orders: [order('PG-A', { items: [item(1), item(2)] })],
    coupons: [coupon('both', '공용 쿠폰', [1, 2]), coupon('second', '상품 2 쿠폰', [2]), coupon('used', '쓴 쿠폰', [1], { status: 'USED' })],
  })
  await login(page); await page.goto('/order-sheets/PG-A')
  const first = page.getByRole('combobox', { name: '상품 1 쿠폰' }); const second = page.getByRole('combobox', { name: '상품 2 쿠폰' })
  await expect(first.locator('option')).toHaveText(['쿠폰 사용 안 함', '공용 쿠폰 · 1,000원 할인'])
  await expect(second.locator('option')).toHaveCount(3)
  await first.selectOption('both')
  await expect(page.getByText('19,000원', { exact: true })).toBeVisible()
  expect(sent('PUT', '/items')[0].body).toEqual({ items: [
    { skuId: 1, productVersion: 3, quantity: 1, memberCouponId: 'both' }, { skuId: 2, productVersion: 3, quantity: 1, memberCouponId: null },
  ] })
  await expect(second.locator('option')).toHaveText(['쿠폰 사용 안 함', '상품 2 쿠폰 · 1,000원 할인'])
  await first.selectOption('')
  await expect(page.getByText('결제 금액20,000원')).toBeVisible()
})

test('내 쿠폰을 못 읽어도 적용한 쿠폰은 뺄 수 있고 다시 조회하면 복구한다', async ({ page }) => {
  let broken = true
  await fakeCore(page, {
    orders: [order('PG-A', { items: [item(1, { memberCouponId: 'c1', discountAmount: 1000 })] })], coupons: [coupon('c1', '내 쿠폰', [1])],
    async on(route, call) { if (!broken || !call.path.endsWith('/me/coupons')) return false; await fail(route, 503, 'SERVICE_UNAVAILABLE', '잠시 후 다시 시도해 주세요.'); return true },
  })
  await login(page); await page.goto('/order-sheets/PG-A')
  const picker = page.getByRole('combobox', { name: '상품 1 쿠폰' })
  await expect(page.getByText('쿠폰을 불러오지 못했어요', { exact: true })).toBeVisible()
  await expect(picker.locator('option')).toHaveText(['쿠폰 사용 안 함', '적용한 쿠폰'])
  broken = false
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(picker.locator('option')).toHaveText(['쿠폰 사용 안 함', '내 쿠폰 · 1,000원 할인'])
})

test('쓸 수 없게 된 쿠폰은 이유를 보여 주고 적용하지 않으며, 0원 주문은 결제할 수 없다', async ({ page }) => {
  const { core } = await fakeCore(page, {
    orders: [order('PG-A', { items: [item(1, { unitPrice: 1000 })] })], coupons: [coupon('gone', '끝난 쿠폰', [1])],
    async on(route, call) {
      if (call.method !== 'PUT') return false
      core.coupons = []
      await fail(route, 409, 'COUPON_UNAVAILABLE', '사용할 수 없는 쿠폰입니다. 쿠폰을 다시 선택해 주세요.'); return true
    },
  })
  await login(page); await page.goto('/order-sheets/PG-A')
  const picker = page.getByRole('combobox', { name: '상품 1 쿠폰' })
  await picker.selectOption('gone')
  await expect(page.getByText('사용할 수 없는 쿠폰입니다. 쿠폰을 다시 선택해 주세요.')).toBeVisible()
  // 다시 조회한 내 쿠폰에는 그 쿠폰이 없다.
  await expect(picker).toHaveCount(0)
  await expect(page.getByText('사용 가능한 쿠폰 없음', { exact: true })).toBeVisible()
  Object.assign(core.orders[0].items[0], { memberCouponId: 'free', discountAmount: 1000 })
  await page.reload()
  await expect(page.getByText('0원은 결제할 수 없어요', { exact: true })).toBeVisible()
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  await expect(page.getByRole('button', { name: '0원 결제하기', exact: true })).toBeDisabled()
})
