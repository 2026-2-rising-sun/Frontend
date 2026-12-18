import { test, expect } from '@playwright/test'
test('Prism: anonymous product read and login-gated checkout/cart', async ({ page, request }) => {
  const result = await request.get('/api/catalog/v1/products/1'); expect(result.ok()).toBeTruthy()
  const product = (await result.json()).data
  await page.goto('/products/1'); await expect(page.getByRole('heading', { name: product.name, exact: true })).toBeVisible()
  // 옵션이 있는 상품은 종류마다 첫 값을 골라야 구매할 수 있다.
  for (const select of await page.getByRole('group', { name: '옵션 선택' }).getByRole('combobox').all()) {
    await select.selectOption(await select.locator('option:not([disabled])').first().getAttribute('value') ?? '')
  }
  await page.getByRole('link', { name: '바로 구매', exact: true }).click()
  await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
  await page.getByLabel('아이디 또는 이메일').fill('user'); await page.getByLabel('비밀번호', { exact: true }).fill('user')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  // 예시 응답의 주문은 이미 결제한 주문이라 주문 상세가 열린다.
  await expect(page).toHaveURL(/\/order-sheets\//)
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
  await page.getByRole('navigation', { name: '바로가기' }).getByRole('link', { name: /^장바구니/ }).click()
  await expect(page.getByRole('heading', { name: '장바구니', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '삭제', exact: true }).first()).toBeVisible()
})
test('Prism: public Live DTO and reads render without login', { tag: '@live' }, async ({ page, request }) => {
  const result = await request.get('/api/live/v1/broadcasts/12'); expect(result.ok()).toBeTruthy()
  const live = (await result.json()).data
  await page.goto('/lives/12'); await expect(page.getByRole('heading', { name: live.title, exact: true })).toBeVisible()
  await page.getByRole('tab', { name: '채팅', exact: true }).click()
  await expect(page.getByRole('link', { name: '로그인하고 참여하기' })).toBeVisible()
  await expect(page.getByRole('button', { name: '좋아요 보내기' })).toBeDisabled()
  await expect(page.getByLabel('최근 채팅')).toBeVisible()
})
test('Prism: member order history and logout', async ({ page }) => {
  await page.goto('/login'); await page.getByLabel('아이디 또는 이메일').fill('user'); await page.getByLabel('비밀번호', { exact: true }).fill('user')
  await page.getByRole('button', { name: '로그인', exact: true }).click(); await expect(page.getByRole('heading', { name: '마이페이지' })).toBeVisible()
  await page.getByRole('navigation', { name: '마이페이지 메뉴' }).getByRole('link', { name: /주문 내역/ }).click()
  await expect(page.getByRole('heading', { name: '주문 내역', exact: true })).toBeVisible()
  await page.getByRole('banner').getByRole('button', { name: '로그아웃', exact: true }).click(); await expect(page.getByRole('heading', { name: '로그인', exact: true })).toBeVisible()
})
