import { test, expect } from '@playwright/test'

for (const { failure, zero } of [
  { failure: false, zero: false }, { failure: true, zero: false }, { failure: false, zero: true },
]) {
  test(`direct checkout ${zero ? 'blocks a zero payable amount' : failure ? 'blocks lookup failure and retries' : 'only offers applicable coupons'}`, async ({ page }) => {
    let unavailable = false
    let lookupFailure = failure
    await page.route(/\/api\/(member|commercecore|catalog|live|notification)\//, async route => {
      const request = route.request(); const url = new URL(request.url()); const path = url.pathname
      const json = (data: unknown) => route.fulfill({ json: { success: true, data } })
      if (path.includes('/auth/')) return json({ accessToken: 'test', refreshToken: 'test' })
      if (path.endsWith('/members/me')) return json({ memberId: 'user', email: 'user@local.test', displayName: '테스트 유저', roles: ['USER'] })
      if (path.endsWith('/order-sheets/active')) return route.fulfill({ status: 204 })
      if (path.endsWith('/me/coupons')) return json(['valid', 'wrong'].map(id => ({ id, couponId: id, name: id === 'valid' ? '상품 전용 쿠폰' : '다른 상품 쿠폰', fixedDiscount: 1000, status: 'AVAILABLE', claimedAt: '2026-01-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z' })))
      if (path.endsWith('/products/1')) return json({ productId: 1, name: '상품', price: 8900, available: 10, salesStatus: 'ON_SALE', purchasable: true })
      if (path.endsWith('/orders/checkout')) {
        const selected = url.searchParams.get('couponId')
        if (selected && lookupFailure) return route.fulfill({ status: 503, json: { error: { message: '일시적으로 조회할 수 없습니다.' } } })
        if (selected === 'wrong' || (selected && unavailable)) return route.fulfill({ status: 409, json: { error: { code: 'CONFLICT', message: '적용 대상 상품이 없습니다.' } } })
        const quantity = Number(url.searchParams.get('quantity'))
        const totalAmount = 8900 * quantity
        // zero: 쿠폰 할인이 상품 금액과 같아 실결제액이 0원이 되는 견적
        const discountAmount = selected ? (zero ? totalAmount : 1000) : 0
        return json({ productId: 1, productName: '상품', unitPrice: 8900, quantity, totalAmount, discountAmount, payableAmount: totalAmount - discountAmount, orderable: true, available: 10, salesStatus: 'ON_SALE', items: [{ itemId: 1, skuId: 11, version: 0, productId: 1, productName: '상품', quantity, unitPrice: 8900, totalAmount }] })
      }
      return route.fulfill({ status: 404, json: { message: path } })
    })
    await page.goto('/login')
    await page.getByLabel('아이디 또는 이메일').fill('user@local.test')
    await page.getByLabel('비밀번호', { exact: true }).fill('user')
    await page.getByRole('button', { name: '로그인', exact: true }).click()
    await expect(page).not.toHaveURL(/\/login$/)
    await page.goto('/checkout?productId=1&quantity=1')
    const picker = page.getByRole('combobox', { name: '사용할 보유 쿠폰' })
    if (failure) {
      await expect(page.getByText('적용 가능한 쿠폰을 확인하지 못했어요', { exact: true })).toBeVisible()
      await expect(picker).toBeDisabled()
      await expect(picker.locator('option')).toHaveText(['쿠폰 사용 안 함'])
      await expect(page.getByText('이 주문에 적용 가능한 보유 쿠폰이 없어요.')).toHaveCount(0)
      lookupFailure = false
      await page.getByRole('button', { name: '다시 조회', exact: true }).click()
    }
    await expect(picker).toBeEnabled()
    await expect(picker.locator('option')).toHaveText(['쿠폰 사용 안 함', '상품 전용 쿠폰 · 1,000원 할인'])
    await picker.selectOption('valid')
    if (zero) {
      await expect(page.getByText('새 결제 계약은 양수 금액만 지원합니다. 쿠폰 선택을 확인해 주세요.', { exact: true })).toBeVisible()
      // 동의까지 마쳐도 0원 주문서는 만들 수 없다.
      await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
      await expect(page.getByRole('button', { name: '결제하기', exact: true })).toBeDisabled()
      return
    }
    await expect(page.getByText('7,900원', { exact: true })).toBeVisible()
    unavailable = true
    await page.getByRole('button', { name: '수량 늘리기' }).click()
    await expect(picker.locator('option')).toHaveText(['쿠폰 사용 안 함'])
    await expect(picker).toHaveValue('')
    await expect(page.getByText('이 주문에 적용 가능한 보유 쿠폰이 없어요.')).toBeVisible()
    await expect(page.getByText('17,800원', { exact: true }).last()).toBeVisible()
  })
}
